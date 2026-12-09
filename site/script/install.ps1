# Luma installer for Windows.
#
# One line (PowerShell):
#   irm https://getluma.nohelll.com/script/install.ps1 | iex
#
# What it does: finds the newest Luma build in github.com/FIEF-nohell/luma-releases, downloads the zip and its
# SHA256 file, checks the hash, installs into %LOCALAPPDATA%\Programs\Luma (no administrator rights needed) and
# adds a Start menu shortcut. Your sessions and settings live in %LOCALAPPDATA%\Luma and are never touched.
# Running it again updates Luma in place; it changes nothing when the program folder holds sessions.
#
# Options (environment variables, because "irm | iex" cannot pass parameters):
#   $env:LUMA_VERSION     = "v0.1.0-dev.cb13b6d"   install this release tag instead of the newest
#   $env:LUMA_INSTALL_DIR = "D:\Apps\Luma"          install somewhere else
#   $env:LUMA_NO_SHORTCUT = "1"                     skip the Start menu shortcut
#   $env:LUMA_UNINSTALL   = "1"                     remove the program and the shortcut (keeps sessions and settings)
# The same options also work as parameters when the file is saved and run: .\install.ps1 -Version <tag> -Uninstall
#
# Parameters used by the Luma app's own update (it downloads and checks the zip itself, then runs this script):
#   -ZipPath <file> -Sha256 <hex>   install this zip (checked against the hash before anything moves), no GitHub lookup
#                                   (after a successful install its folder goes when it is %TEMP%\luma-update-<32 hex>)
#   -Tag <tag>                      written into the luma.installed marker
#   -WaitPid <pid>                  first wait (up to 60 s) for that process to end
#   -Start                          start the new luma.exe at the end
#   -LogPath <file>                 append a transcript of the run to this file
# Tests only: -NoMsi (skip the MSI check) and -ShortcutPath <file.lnk> (use this shortcut file).

# Everything runs inside one function that is called on the last line, so a download cut short runs nothing.
function Install-Luma {
    [CmdletBinding()]
    param(
        [string]$Version = $env:LUMA_VERSION,
        [string]$InstallDir = $env:LUMA_INSTALL_DIR,
        [switch]$NoShortcut = ($env:LUMA_NO_SHORTCUT -eq "1"),
        [switch]$Uninstall = ($env:LUMA_UNINSTALL -eq "1"),
        [string]$ZipPath = "",
        [string]$Sha256 = "",
        [string]$Tag = "",
        [int]$WaitPid = 0,
        [switch]$Start,
        [string]$LogPath = "",
        [switch]$NoMsi,
        [string]$ShortcutPath = ""
    )

    $ErrorActionPreference = "Stop"
    $ProgressPreference = "SilentlyContinue"   # the progress bar makes Invoke-WebRequest very slow in PowerShell 5.1
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

    $repo = "FIEF-nohell/luma-releases"
    $marker = "luma.installed"   # tells luma.exe to keep its settings in %LOCALAPPDATA%\Luma, not in the program folder
    if (-not $InstallDir) { $InstallDir = Join-Path $env:LOCALAPPDATA "Programs\Luma" }
    $InstallDir = [IO.Path]::GetFullPath($InstallDir)
    $shortcut = $ShortcutPath
    if (-not $shortcut) { $shortcut = Join-Path ([Environment]::GetFolderPath("Programs")) "Luma.lnk" }

    function Say([string]$text) { Write-Host "luma: $text" }

    $transcribing = $false
    if ($LogPath) {
        [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($LogPath))) | Out-Null
        Start-Transcript -LiteralPath ([IO.Path]::GetFullPath($LogPath)) -Append | Out-Null
        $transcribing = $true
    }
    try {

        if (-not [Environment]::Is64BitOperatingSystem) { throw "Luma needs 64 bit Windows." }

        # An MSI install owns its files; overwriting them would break its repair and uninstall.
        $msi = Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*" -ErrorAction SilentlyContinue |
            Where-Object { $_.DisplayName -eq "Luma" -and $_.WindowsInstaller -eq 1 } | Select-Object -First 1
        if ($NoMsi) { $msi = $null }
        $msiHere = $false
        if ($msi) {
            if (-not $msi.InstallLocation) { $msiHere = $true }
            else { $msiHere = ([IO.Path]::GetFullPath($msi.InstallLocation).TrimEnd("\") -eq $InstallDir.TrimEnd("\")) }
        }
        if ($msiHere) {
            throw "Luma is installed with the MSI installer. Update it with a newer MSI, or uninstall it first (Settings > Apps > Luma) and run this script again."
        }

        # Only ever delete a folder that holds a Luma install (or nothing at all).
        function Assert-LumaFolder([string]$dir) {
            if (-not (Test-Path -LiteralPath $dir)) { return }
            $items = @(Get-ChildItem -LiteralPath $dir -Force)
            if ($items.Count -eq 0) { return }
            if (-not (Test-Path -LiteralPath (Join-Path $dir "luma.exe")) -or -not (Test-Path -LiteralPath (Join-Path $dir $marker))) {
                throw "$dir is not empty and is not a Luma install made by this script. Choose another folder with `$env:LUMA_INSTALL_DIR."
            }
        }

        function Assert-NotRunning([string]$dir) {
            $prefix = $dir.TrimEnd("\") + "\"
            $running = Get-Process -Name luma, luma-cli -ErrorAction SilentlyContinue |
                Where-Object { $_.Path -and $_.Path.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase) }
            if ($running) { throw "Luma is running from $dir. Close it and run the script again." }
        }

        # The shortcut is ours only when it points into this install folder (an MSI or another copy may own Luma.lnk).
        function Test-ShortcutOurs {
            if (-not (Test-Path -LiteralPath $shortcut)) { return $false }
            $target = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut).TargetPath
            return ($target -and $target.StartsWith($InstallDir.TrimEnd("\") + "\", [StringComparison]::OrdinalIgnoreCase))
        }

        # Sessions are never removed with the program: a folder this script replaces or removes (the program folder
        # and its .new and .old leftovers) must not hold a known sessions folder or a session.
        function Test-Inside([string]$path, [string]$root) {
            $p = [IO.Path]::GetFullPath($path).TrimEnd("\") + "\"
            return $p.StartsWith(([IO.Path]::GetFullPath($root).TrimEnd("\") + "\"), [StringComparison]::OrdinalIgnoreCase)
        }
        function Get-SessionRoots {
            $roots = @(Join-Path $env:LOCALAPPDATA "Luma\Sessions")
            foreach ($cfg in @((Join-Path $env:LOCALAPPDATA "Luma\luma.json"), (Join-Path $InstallDir "luma.json"))) {
                if (-not (Test-Path -LiteralPath $cfg -PathType Leaf)) { continue }
                try {
                    $root = (Get-Content -LiteralPath $cfg -Raw | ConvertFrom-Json).settings."files.sessionsRoot"
                    if ($root -is [string] -and $root -and [IO.Path]::IsPathRooted($root)) { $roots += $root }
                } catch { Say "could not read $cfg; looking for session.json files only." }
            }
            return $roots
        }
        function Assert-NoSessions([string[]]$dirs) {
            $roots = @(Get-SessionRoots)
            foreach ($dir in $dirs) {
                if (-not (Test-Path -LiteralPath $dir -PathType Container)) { continue }
                $why = $null
                foreach ($r in $roots) {
                    if (-not $why -and (Test-Path -LiteralPath $r) -and (Test-Inside $r $dir)) { $why = "the sessions folder $r lies inside it" }
                }
                if (-not $why) {
                    $hit = Get-ChildItem -LiteralPath $dir -Recurse -Force -File -Filter "session.json" -ErrorAction SilentlyContinue |
                        Where-Object { $_.Name -eq "session.json" } | Select-Object -First 1
                    if ($hit) { $why = "it holds the session $($hit.DirectoryName)" }
                }
                if ($why) {
                    throw "$dir holds Luma sessions ($why). Move them out of the program folder first (or point the Sessions folder setting elsewhere and move them). Nothing was changed."
                }
            }
        }

        # The app's update starts this script while Luma is still closing: wait for it.
        if ($WaitPid -gt 0) {
            $proc = Get-Process -Id $WaitPid -ErrorAction SilentlyContinue
            if ($proc) {
                Say "waiting for process $WaitPid to end"
                if (-not $proc.WaitForExit(60000)) { throw "Process $WaitPid is still running after 60 seconds. Close Luma and run the update again." }
            }
        }

        if ($Uninstall) {
            Assert-LumaFolder $InstallDir
            Assert-NotRunning $InstallDir
            Assert-NoSessions @($InstallDir)
            if (Test-Path -LiteralPath $InstallDir) { Remove-Item -LiteralPath $InstallDir -Recurse -Force }
            if (Test-ShortcutOurs) { Remove-Item -LiteralPath $shortcut -Force }
            Say "removed $InstallDir and its Start menu shortcut. Sessions and settings in $(Join-Path $env:LOCALAPPDATA 'Luma') are kept."
            Say "next time use: irm https://getluma.nohelll.com/script/uninstall.ps1 | iex (it also removes MSI installs and asks about your data)"
            Remove-Item Env:LUMA_UNINSTALL -ErrorAction SilentlyContinue   # else the next install line in this window would uninstall again
            return
        }

        # Find the release, or take the zip the caller already downloaded and checked.
        if ($ZipPath) {
            if ($Sha256 -cnotmatch "^[0-9a-fA-F]{64}$") { throw "-ZipPath needs -Sha256 with the 64 hex digits of the zip's SHA256." }
            $ZipPath = [IO.Path]::GetFullPath($ZipPath)
            if (-not (Test-Path -LiteralPath $ZipPath -PathType Leaf)) { throw "The zip $ZipPath does not exist." }
            $releaseTag = $Tag
            Say "installing $(if ($releaseTag) { $releaseTag } else { $ZipPath }) into $InstallDir"
        } else {
            $headers = @{ "User-Agent" = "luma-install"; "Accept" = "application/vnd.github+json" }
            $api = if ($Version) { "https://api.github.com/repos/$repo/releases/tags/$Version" } else { "https://api.github.com/repos/$repo/releases/latest" }
            try { $release = Invoke-RestMethod -Uri $api -Headers $headers } catch { throw "Could not find the Luma release ($api): $($_.Exception.Message)" }
            $zipAsset = $release.assets | Where-Object { $_.name -like "Luma-*-win-x64.zip" } | Select-Object -First 1
            $sumAsset = $release.assets | Where-Object { $_.name -eq "$($zipAsset.name).sha256" } | Select-Object -First 1
            if (-not $zipAsset -or -not $sumAsset) { throw "Release $($release.tag_name) has no Windows zip with a .sha256 file." }
            $releaseTag = $release.tag_name
            Say "installing $releaseTag into $InstallDir"
        }

        Assert-LumaFolder $InstallDir
        Assert-NotRunning $InstallDir
        Assert-NoSessions @($InstallDir, "$InstallDir.new", "$InstallDir.old")

        $work = Join-Path ([IO.Path]::GetTempPath()) ("luma-install-" + [Guid]::NewGuid().ToString("N"))
        [IO.Directory]::CreateDirectory($work) | Out-Null
        try {
            if ($ZipPath) {
                $zip = $ZipPath
                $expected = $Sha256.ToLowerInvariant()
            } else {
                $zip = Join-Path $work $zipAsset.name
                Say "downloading $($zipAsset.name) ($([math]::Round($zipAsset.size / 1MB)) MB)"
                Invoke-WebRequest -Uri $zipAsset.browser_download_url -OutFile $zip -UseBasicParsing -Headers @{ "User-Agent" = "luma-install" }
                $sumText = (Invoke-WebRequest -Uri $sumAsset.browser_download_url -UseBasicParsing -Headers @{ "User-Agent" = "luma-install" }).Content
                if ($sumText -is [byte[]]) { $sumText = [Text.Encoding]::ASCII.GetString($sumText) }
                $expected = ($sumText.Trim() -split "\s+")[0].ToLowerInvariant()
            }
            $sha = [Security.Cryptography.SHA256]::Create()
            $stream = [IO.File]::OpenRead($zip)
            try { $actual = (-join ($sha.ComputeHash($stream) | ForEach-Object { $_.ToString("x2") })) } finally { $stream.Dispose(); $sha.Dispose() }
            if ($expected -notmatch "^[0-9a-f]{64}$" -or $actual -ne $expected) {
                throw "SHA256 check failed (expected $expected, got $actual). Nothing was installed."
            }
            Say "SHA256 ok"

            $unpacked = Join-Path $work "unpacked"
            Expand-Archive -LiteralPath $zip -DestinationPath $unpacked
            $source = Join-Path $unpacked "Luma"
            if (-not (Test-Path -LiteralPath (Join-Path $source "luma.exe"))) { throw "The zip has no Luma\luma.exe." }

            # Replace the program folder: stage next to it, then swap, so a failure leaves the old version usable.
            [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($InstallDir.TrimEnd("\"))) | Out-Null
            $staged = "$InstallDir.new"
            $old = "$InstallDir.old"
            foreach ($d in @($staged, $old)) { if (Test-Path -LiteralPath $d) { Remove-Item -LiteralPath $d -Recurse -Force } }
            Move-Item -LiteralPath $source -Destination $staged
            Set-Content -LiteralPath (Join-Path $staged $marker) -Value $releaseTag -Encoding ascii
            if (Test-Path -LiteralPath $InstallDir) { Move-Item -LiteralPath $InstallDir -Destination $old }
            try {
                Move-Item -LiteralPath $staged -Destination $InstallDir
            } catch {
                if (Test-Path -LiteralPath $old) { Move-Item -LiteralPath $old -Destination $InstallDir }
                throw
            }
            if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force }
        } finally {
            Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
        }

        if (-not $NoShortcut -and (Test-Path -LiteralPath $shortcut) -and -not (Test-ShortcutOurs)) {
            Say "kept the existing Start menu shortcut, it belongs to another Luma install."
        } elseif (-not $NoShortcut) {
            $shell = New-Object -ComObject WScript.Shell
            $link = $shell.CreateShortcut($shortcut)
            $link.TargetPath = Join-Path $InstallDir "luma.exe"
            $link.WorkingDirectory = $InstallDir
            $link.IconLocation = (Join-Path $InstallDir "assets\icons\luma.ico") + ",0"
            $link.Description = "Luma: video to 3D point cloud"
            $link.Save()
        }

        # The app's own download folder (%TEMP%\luma-update-<32 hex>, holding the zip) is not needed any more.
        if ($ZipPath) {
            $zipDir = [IO.Path]::GetDirectoryName($ZipPath)
            $tempDir = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd("\")
            if ([IO.Path]::GetFileName($zipDir) -cmatch '^luma-update-[0-9a-f]{32}$' -and
                [string]::Equals([IO.Path]::GetDirectoryName($zipDir), $tempDir, [StringComparison]::OrdinalIgnoreCase) -and
                -not ($LogPath -and (Test-Inside $LogPath $zipDir))) {
                Remove-Item -LiteralPath $zipDir -Recurse -Force -ErrorAction SilentlyContinue
                if (Test-Path -LiteralPath $zipDir) { Say "could not remove the download $zipDir" } else { Say "removed the download $zipDir" }
            }
        }

        Say "done. Start Luma from the Start menu or run: & '$(Join-Path $InstallDir 'luma.exe')'"
        Say "the build is not code signed yet; Windows may show 'Unknown publisher' on first start (More info, Run anyway)."
        if ($Start) { Start-Process -FilePath (Join-Path $InstallDir "luma.exe") -WorkingDirectory $InstallDir }
    } catch {
        Say "failed: $($_.Exception.Message)"
        # Started by the app in its own window: keep it open until the user has read the error.
        if ($WaitPid -gt 0 -and -not [Console]::IsInputRedirected) { Read-Host "luma: press Enter to close this window" | Out-Null }
        throw
    } finally {
        if ($transcribing) { Stop-Transcript | Out-Null }
    }
}

Install-Luma @args
