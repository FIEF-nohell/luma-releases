# Luma uninstaller for Windows.
#
# One line (PowerShell):
#   irm https://getluma.nohelll.com/script/uninstall.ps1 | iex
#
# What it removes: the Luma program, however it was installed.
#   - Installed with install.ps1: the program folder (only if it holds luma.exe and the luma.installed marker) and
#     the Start menu shortcut when it points into that folder.
#   - Installed with the MSI: Windows' own uninstall of that MSI (its window opens), which removes exactly what the
#     MSI installed (program files, shortcut, the .ply "Open with" entry, its registry key).
#   - Leftover update downloads in %TEMP% (luma-update-*).
# It removes nothing when a folder it would remove holds sessions (a sessions folder or a session.json inside).
# What it keeps: your sessions and your settings, logs and caches in %LOCALAPPDATA%\Luma. At the end it asks
# whether to move the settings, logs and caches to the Recycle Bin, and then, for each sessions folder, whether to
# move the sessions in it too (type DELETE; only the session folders go, other files there stay). Both default to
# keeping everything. Without a console it asks nothing and keeps all.
#
# Options (environment variables, because "irm | iex" cannot pass parameters):
#   $env:LUMA_INSTALL_DIR = "D:\Apps\Luma"   the folder install.ps1 installed into, when it was not the default
# Saved and run as a file: .\uninstall.ps1 [-InstallDir <folder>] [-KeepData] [-NoMsi]
#   -KeepData  ask nothing, keep all data      -NoMsi  leave MSI installs alone (tests)

function Uninstall-Luma {
    [CmdletBinding()]
    param(
        [string]$InstallDir = $env:LUMA_INSTALL_DIR,
        [switch]$KeepData,
        [switch]$NoMsi,
        [string]$ShortcutPath = ""
    )

    $ErrorActionPreference = "Stop"
    $marker = "luma.installed"
    $dataDir = Join-Path $env:LOCALAPPDATA "Luma"
    if (-not $InstallDir) { $InstallDir = Join-Path $env:LOCALAPPDATA "Programs\Luma" }
    $InstallDir = [IO.Path]::GetFullPath($InstallDir).TrimEnd("\")
    $shortcut = $ShortcutPath
    if (-not $shortcut) { $shortcut = Join-Path ([Environment]::GetFolderPath("Programs")) "Luma.lnk" }

    function Say([string]$text) { Write-Host "luma: $text" }
    function Norm([string]$p) { return ([IO.Path]::GetFullPath($p).TrimEnd("\") + "\") }
    function Test-Inside([string]$path, [string]$root) { return (Norm $path).StartsWith((Norm $root), [StringComparison]::OrdinalIgnoreCase) }
    function Test-LumaFolder([string]$dir) {
        return (Test-Path -LiteralPath (Join-Path $dir "luma.exe")) -and (Test-Path -LiteralPath (Join-Path $dir $marker))
    }
    # $ui "AllDialogs": Windows shows its own dialogs, and asks first when the item cannot go to a Recycle Bin (a drive
    # without one, or with it switched off); with "OnlyErrorDialogs" that would be a silent permanent delete.
    function Send-ToRecycleBin([string]$path, [string]$ui = "AllDialogs") {
        Add-Type -AssemblyName Microsoft.VisualBasic
        if (Test-Path -LiteralPath $path -PathType Container) {
            [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($path, $ui, "SendToRecycleBin")
        } else {
            [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($path, $ui, "SendToRecycleBin")
        }
    }
    # A line for a folder on a drive that may have no Recycle Bin (network, removable, unknown); empty for a fixed drive.
    function Get-RecycleNote([string]$path) {
        $root = [IO.Path]::GetPathRoot([IO.Path]::GetFullPath($path))
        $type = "network"
        if ($root -match '^[A-Za-z]:\\?$') {
            try { $type = ([IO.DriveInfo]::new($root)).DriveType.ToString().ToLowerInvariant() } catch { $type = "unknown" }
        }
        if ($type -eq "fixed") { return "" }
        return "$path is on a $type drive, which may have no Recycle Bin: there Windows deletes permanently and asks you first."
    }
    # Drive roots, share roots and Windows' own folders (and any folder holding one of them) are never recycled whole.
    function Test-ProtectedFolder([string]$path) {
        if ($path -match '^[A-Za-z]:\\?$') { return $true }
        $full = [IO.Path]::GetFullPath($path).TrimEnd("\")
        $root = [IO.Path]::GetPathRoot($full)
        if (-not $root -or $full.Length -le $root.TrimEnd("\").Length) { return $true }
        $special = @("UserProfile", "MyDocuments", "Desktop", "LocalApplicationData", "ApplicationData", "Windows",
            "ProgramFiles", "ProgramFilesX86", "CommonApplicationData", "MyPictures", "MyVideos", "MyMusic") |
            ForEach-Object { [Environment]::GetFolderPath($_) }
        $special += @($env:USERPROFILE, $env:LOCALAPPDATA, $env:APPDATA, $env:OneDrive)
        if ($env:USERPROFILE) { $special += (Join-Path $env:USERPROFILE "Downloads") }
        foreach ($s in $special) { if ($s -and (Test-Inside $s $full)) { return $true } }
        return $false
    }
    # The session folders under a sessions folder: each folder holding a session.json, the outermost one only.
    function Get-SessionFolders([string]$root) {
        $dirs = @(Get-ChildItem -LiteralPath $root -Recurse -Force -File -Filter "session.json" -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -eq "session.json" } | ForEach-Object { $_.DirectoryName } |
            Sort-Object -Property @{ Expression = { $_.Length } }, @{ Expression = { $_ } } -Unique)
        $out = @()
        foreach ($d in $dirs) {
            if (@($out | Where-Object { Test-Inside $d $_ }).Count -eq 0) { $out += $d }
        }
        return $out
    }
    # Per sessions folder: typing DELETE moves its session folders to the Recycle Bin; other entries stay.
    function Invoke-SessionQuestions([string[]]$roots) {
        foreach ($s in $roots) {
            $folders = @(Get-SessionFolders $s)
            foreach ($f in @($folders | Where-Object { Test-ProtectedFolder $_ })) {
                Say "kept $f (a drive root or a Windows folder is never deleted as a whole)"
            }
            $folders = @($folders | Where-Object { -not (Test-ProtectedFolder $_) })
            if ($folders.Count -eq 0) { Say "kept $s (no sessions to remove there)"; continue }
            $note = Get-RecycleNote $s
            if ($note) { Say $note }
            $answer = Read-Host "luma: sessions folder $s holds $($folders.Count) sessions. Type DELETE to move those session folders to the Recycle Bin (other files there stay), or press Enter to keep them"
            if ($answer -cne "DELETE") { Say "kept $s"; continue }
            $moved = 0
            foreach ($f in $folders) {
                try { Send-ToRecycleBin $f "AllDialogs"; $moved++ }
                catch {
                    if ($_.Exception.GetBaseException() -isnot [OperationCanceledException]) { throw }
                    Say "cancelled: kept $f and the sessions after it."
                    break
                }
            }
            Say "moved $moved session folders from $s to the Recycle Bin; the folder itself and its other files stay."
        }
    }
    function Get-RunningLuma { return @(Get-Process -Name luma, luma-cli -ErrorAction SilentlyContinue) }
    # Why a folder must not be removed as a whole: a known sessions folder lies inside it or a session is below it.
    function Find-SessionsIn([string]$dir, [string[]]$roots) {
        if (-not (Test-Path -LiteralPath $dir -PathType Container)) { return $null }
        foreach ($r in $roots) {
            if ((Test-Path -LiteralPath $r) -and (Test-Inside $r $dir)) { return "the sessions folder $r lies inside it" }
        }
        $hit = Get-ChildItem -LiteralPath $dir -Recurse -Force -File -Filter "session.json" -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -eq "session.json" } | Select-Object -First 1
        if ($hit) { return "it holds the session $($hit.DirectoryName)" }
        return $null
    }

    # Nothing is removed while a Luma runs from the program folder (it holds files there). An MSI copy is closed by
    # Windows' own uninstall. A Luma running from elsewhere only stops the data questions at the end.
    $inFolder = @(Get-RunningLuma | Where-Object { $_.Path -and (Test-Inside $_.Path $InstallDir) })
    if ($inFolder.Count -gt 0) {
        throw "Luma is running from $InstallDir. Close it and run this line again. Nothing was removed."
    }

    # The sessions folders, read before anything is removed: the default one and the Sessions folder setting.
    $sessionRoots = @(Join-Path $dataDir "Sessions")
    foreach ($cfg in @((Join-Path $dataDir "luma.json"), (Join-Path $InstallDir "luma.json"))) {
        if (-not (Test-Path -LiteralPath $cfg)) { continue }
        try {
            $root = (Get-Content -LiteralPath $cfg -Raw | ConvertFrom-Json).settings."files.sessionsRoot"
            if ($root -is [string] -and $root -and [IO.Path]::IsPathRooted($root)) { $sessionRoots += $root }
        } catch { Say "could not read $cfg; only the default sessions folder is known." }
    }
    $sessionRoots = @($sessionRoots | ForEach-Object { [IO.Path]::GetFullPath($_).TrimEnd("\") } | Select-Object -Unique)
    $removed = $false

    # Sessions are never removed with the program: refuse before anything is removed when a folder that would go
    # (the program folder and its .new and .old leftovers holding luma.exe) holds sessions.
    foreach ($d in @($InstallDir, "$InstallDir.new", "$InstallDir.old")) {
        if ($d -ne $InstallDir -and -not (Test-Path -LiteralPath (Join-Path $d "luma.exe"))) { continue }
        $why = Find-SessionsIn $d $sessionRoots
        if ($why) {
            throw "$d holds Luma sessions ($why). Move them out of the program folder first (or point the Sessions folder setting elsewhere and move them). Nothing was removed."
        }
    }

    # 1. MSI installs of Luma for this user (a per-user MSI registers under HKCU and, through the installer service, HKLM).
    if (-not $NoMsi) {
        $keys = @("HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*", "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*")
        $codes = @(Get-ItemProperty $keys -ErrorAction SilentlyContinue |
            Where-Object { $_.DisplayName -eq "Luma" -and $_.WindowsInstaller -eq 1 -and $_.PSChildName -match '^\{[0-9A-Fa-f-]{36}\}$' } |
            ForEach-Object { $_.PSChildName } | Select-Object -Unique)
        foreach ($code in $codes) {
            Say "removing the MSI install $code (Windows opens its uninstall window)"
            $p = Start-Process -FilePath "msiexec.exe" -ArgumentList @("/x", $code) -Wait -PassThru
            if ($p.ExitCode -eq 1605) { continue }   # not installed for this user
            if ($p.ExitCode -eq 1602) { throw "The MSI uninstall was cancelled. Nothing else was removed." }
            if ($p.ExitCode -ne 0 -and $p.ExitCode -ne 3010) { throw "The MSI uninstall ended with code $($p.ExitCode). Remove Luma in Settings > Apps instead." }
            $removed = $true
        }
    }

    # 2. The install.ps1 copy: only a folder that holds luma.exe and the marker (or nothing at all).
    if (Test-Path -LiteralPath $InstallDir) {
        $items = @(Get-ChildItem -LiteralPath $InstallDir -Force)
        if ($items.Count -gt 0 -and -not (Test-LumaFolder $InstallDir)) {
            throw "$InstallDir is not a Luma install made by install.ps1, so it was left alone."
        }
        Remove-Item -LiteralPath $InstallDir -Recurse -Force
        Say "removed $InstallDir"
        $removed = $true
    }
    foreach ($d in @("$InstallDir.new", "$InstallDir.old")) {
        if ((Test-Path -LiteralPath $d) -and (Test-Path -LiteralPath (Join-Path $d "luma.exe"))) { Remove-Item -LiteralPath $d -Recurse -Force }
    }
    if (Test-Path -LiteralPath $shortcut) {
        $target = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut).TargetPath
        if ($target -and (Test-Inside $target $InstallDir)) { Remove-Item -LiteralPath $shortcut -Force; Say "removed the Start menu shortcut" }
    }
    Get-ChildItem -LiteralPath ([IO.Path]::GetTempPath()) -Directory -Filter "luma-update-*" -ErrorAction SilentlyContinue |
        ForEach-Object { Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }
    if (-not $removed) { Say "no Luma program found (looked for MSI installs and $InstallDir)." }

    # 3. Data: kept unless the user says otherwise right here.
    $interactive = [Environment]::UserInteractive -and -not [Console]::IsInputRedirected
    if ($KeepData -or -not $interactive) {
        Say "kept your sessions and your settings, logs and caches in $dataDir."
        return
    }
    if ((Get-RunningLuma).Count -gt 0) {
        Say "Luma is still running, so nothing was asked about your data: kept your sessions and your settings, logs and caches in $dataDir."
        return
    }
    $sessionsHere = @($sessionRoots | Where-Object { Test-Path -LiteralPath $_ })
    if (Test-Path -LiteralPath $dataDir) {
        $answer = Read-Host "luma: also move your settings, logs and caches in $dataDir to the Recycle Bin? Sessions are not included. [y/N]"
        if ($answer -match '^(y|yes)$') {
            $dataUi = if (Get-RecycleNote $dataDir) { "AllDialogs" } else { "OnlyErrorDialogs" }
            foreach ($item in @(Get-ChildItem -LiteralPath $dataDir -Force)) {
                $keep = $false
                foreach ($s in $sessionsHere) { if ((Test-Inside $s $item.FullName) -or (Test-Inside $item.FullName $s)) { $keep = $true } }
                if (-not $keep -and $item.PSIsContainer -and
                    (Get-ChildItem -LiteralPath $item.FullName -Recurse -Filter "session.json" -Force -ErrorAction SilentlyContinue | Select-Object -First 1)) { $keep = $true }
                if ($keep) { Say "kept $($item.FullName) (it holds sessions)"; continue }
                Send-ToRecycleBin $item.FullName $dataUi
            }
            Say "moved the settings, logs and caches to the Recycle Bin."
        }
    }
    Invoke-SessionQuestions $sessionsHere
    Say "done."
}

Uninstall-Luma @args
