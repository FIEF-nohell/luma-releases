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
# What it keeps: your sessions and your settings, logs and caches in %LOCALAPPDATA%\Luma. At the end it asks
# whether to move the settings, logs and caches to the Recycle Bin, and then, for each sessions folder, whether to
# move that one too (type DELETE). Both default to keeping everything. Without a console it asks nothing and keeps all.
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
    function Send-ToRecycleBin([string]$path) {
        Add-Type -AssemblyName Microsoft.VisualBasic
        if (Test-Path -LiteralPath $path -PathType Container) {
            [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($path, "OnlyErrorDialogs", "SendToRecycleBin")
        } else {
            [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($path, "OnlyErrorDialogs", "SendToRecycleBin")
        }
    }
    function Get-RunningLuma { return @(Get-Process -Name luma, luma-cli -ErrorAction SilentlyContinue) }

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
            foreach ($item in @(Get-ChildItem -LiteralPath $dataDir -Force)) {
                $keep = $false
                foreach ($s in $sessionsHere) { if ((Test-Inside $s $item.FullName) -or (Test-Inside $item.FullName $s)) { $keep = $true } }
                if (-not $keep -and $item.PSIsContainer -and
                    (Get-ChildItem -LiteralPath $item.FullName -Recurse -Filter "session.json" -Force -ErrorAction SilentlyContinue | Select-Object -First 1)) { $keep = $true }
                if ($keep) { Say "kept $($item.FullName) (it holds sessions)"; continue }
                Send-ToRecycleBin $item.FullName
            }
            Say "moved the settings, logs and caches to the Recycle Bin."
        }
    }
    foreach ($s in $sessionsHere) {
        $count = @(Get-ChildItem -LiteralPath $s -Recurse -Filter "session.json" -Force -ErrorAction SilentlyContinue).Count
        $answer = Read-Host "luma: sessions folder $s holds $count sessions. Type DELETE to move it to the Recycle Bin, or press Enter to keep it"
        if ($answer -ceq "DELETE") { Send-ToRecycleBin $s; Say "moved $s to the Recycle Bin." } else { Say "kept $s" }
    }
    Say "done."
}

Uninstall-Luma @args
