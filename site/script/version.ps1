# Luma version check for Windows.
#
# One line (PowerShell):
#   irm https://getluma.nohelll.com/script/version.ps1 | iex
#
# Prints the newest public Luma build as the installer and the app see it: version, build (commit), build time,
# publish time, the download and its SHA256. It reads https://getluma.nohelll.com/script/latest.json and changes
# nothing. If Luma was installed with install.ps1 it also names the installed build.
#
# Options (environment variables, because "irm | iex" cannot pass parameters):
#   $env:LUMA_INSTALL_DIR = "D:\Apps\Luma"   where install.ps1 installed Luma, when it was not the default
# Saved and run as a file: .\version.ps1 [-Json] [-ManifestPath <latest.json>] (-Json prints the manifest as it is)

function Show-LumaVersion {
    [CmdletBinding()]
    param(
        [string]$ManifestPath = "",
        [string]$ManifestUrl = "https://getluma.nohelll.com/script/latest.json",
        [string]$InstallDir = $env:LUMA_INSTALL_DIR,
        [switch]$Json
    )

    $ErrorActionPreference = "Stop"
    $ProgressPreference = "SilentlyContinue"
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $url = $ManifestUrl

    if ($ManifestPath) {
        $text = [IO.File]::ReadAllText([IO.Path]::GetFullPath($ManifestPath))
    } else {
        try { $text = (Invoke-WebRequest -Uri $url -UseBasicParsing -Headers @{ "User-Agent" = "luma-version" }).Content }
        catch {
            $status = 0
            if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
            if ($status -eq 404) {
                Write-Output "luma: no published build manifest yet; the newest build is listed at https://github.com/FIEF-nohell/luma-releases/releases"
                return
            }
            throw "Could not read $url : $($_.Exception.Message)"
        }
        if ($text -is [byte[]]) { $text = [Text.Encoding]::UTF8.GetString($text) }
    }
    if ($Json) { Write-Output $text.Trim(); return }

    $m = $text | ConvertFrom-Json
    $zip = $m.assets.zip
    # PowerShell 7 turns ISO times into dates (Kind Utc for a trailing Z), 5.1 keeps the text: print both the same way.
    function Format-Utc($value) {
        if ($value -is [DateTime] -and $value.Kind -eq [DateTimeKind]::Utc) { return $value.ToUniversalTime().ToString("yyyy-MM-dd HH:mm:ss") + " UTC" }
        if ("$value" -cmatch '^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)Z$') { return $Matches[1] + " " + $Matches[2] + " UTC" }
        throw "latest.json holds a time that is not UTC: $value"
    }
    if ($m.schema -ne 1) { throw "latest.json has format $($m.schema); this script reads format 1." }
    if ("$($m.version)" -notmatch '^\d+\.\d+\.\d+$') { throw "latest.json has no valid version." }
    if ("$($m.commit)" -cnotmatch '^[0-9a-f]{40}([0-9a-f]{24})?$') { throw "latest.json has no valid commit." }
    if (-not $zip -or "$($zip.sha256)" -cnotmatch '^[0-9a-f]{64}$') { throw "latest.json has no valid zip SHA256." }
    $short = "$($m.commit)".Substring(0, 7)

    Write-Output ("Luma {0}, {1} build {2}" -f $m.version, $m.channel, $short)
    Write-Output ("  commit     {0}" -f $m.commit)
    Write-Output ("  built      {0}" -f (Format-Utc $m.build_time))
    Write-Output ("  published  {0}" -f (Format-Utc $m.published))
    Write-Output ("  download   {0} ({1:N1} MB)" -f $zip.name, ([double]$zip.size / 1MB))
    Write-Output ("  sha256     {0}" -f $zip.sha256)
    Write-Output ("  release    {0}" -f $m.release_url)

    if (-not $InstallDir) { $InstallDir = Join-Path $env:LOCALAPPDATA "Programs\Luma" }
    $markerPath = Join-Path $InstallDir "luma.installed"
    if (Test-Path -LiteralPath $markerPath) {
        $installed = ([IO.File]::ReadAllText($markerPath)).Trim()
        if ($installed -eq $m.tag) { $state = "the newest build" }
        elseif ($installed -match '^v\d') { $state = "an update is available: irm https://getluma.nohelll.com/script/install.ps1 | iex" }
        else { $installed = "(build not recorded)"; $state = "installed with the MSI or by hand" }
        Write-Output ("  installed  {0} in {1}, {2}" -f $installed, $InstallDir, $state)
    }
}

Show-LumaVersion @args
