<p><img src="site/brand/luma-app-icon.svg" width="72" height="72" alt="Luma logo"></p>

# Luma releases

Public Windows builds of Luma, a Windows 11 application that turns a video into a colored 3D point cloud. The source code is private; this repository only holds the builds and the installer script.

## Install

In PowerShell:

```powershell
irm https://getluma.nohelll.com/script/install.ps1 | iex
```

This installs the newest build into `%LOCALAPPDATA%\Programs\Luma` (no administrator rights needed) and adds a Start menu shortcut. Run the same line again to update. The script checks the SHA256 of the download before it installs anything. Read [site/script/install.ps1](site/script/install.ps1) before running it if you like; it is short.

Options, set before the line above:

```powershell
$env:LUMA_VERSION = "v0.1.0-dev.cb13b6d"   # a specific build (see Releases)
$env:LUMA_INSTALL_DIR = "D:\Apps\Luma"      # another folder
$env:LUMA_NO_SHORTCUT = "1"                 # no Start menu shortcut
```

Manual install: download `Luma-<version>-win-x64.zip` from [Releases](https://github.com/FIEF-nohell/luma-releases/releases), check it against the `.sha256` file, extract it and start `Luma\luma.exe`.

## Which build is the newest

```powershell
irm https://getluma.nohelll.com/script/version.ps1 | iex
```

Prints the newest public build (version, commit, build time, download, SHA256) and, if you installed with the script above, which build you have. It only reads [site/script/latest.json](site/script/latest.json) and changes nothing. Luma itself reads the same file once a day to tell you about a newer build (Settings, Updates turns that off); it sends a plain request for that file and nothing else.

## Uninstall

```powershell
irm https://getluma.nohelll.com/script/uninstall.ps1 | iex
```

This removes the program however you installed it: the script install (folder and Start menu shortcut) and the MSI installer (Windows opens its own uninstall window). Your sessions and your settings, logs and caches in `%LOCALAPPDATA%\Luma` are kept. At the end it asks two questions, both answered No by default: whether to move the settings, logs and caches to the Recycle Bin, and then, for each sessions folder, whether to move it too (you have to type `DELETE`). Without a console it asks nothing and keeps everything. For a very large folder Windows may delete permanently instead of using the Recycle Bin and asks you itself.

The older line `$env:LUMA_UNINSTALL = "1"; irm https://getluma.nohelll.com/script/install.ps1 | iex` still works; it removes only the script install and never touches your data.

## Requirements

- Windows 11, 64 bit.
- A GPU with OpenGL 4.5 for the viewer. Dense depth runs on DirectML (a Direct3D 12 GPU); without it the sparse point cloud still works.

## Notes

- These are development builds. The builds are not code signed yet, so Windows may show "Unknown publisher" on first start (More info, Run anyway).
- Sessions and settings live in `%LOCALAPPDATA%\Luma`; installing and updating never touch them, and uninstalling keeps them unless you say otherwise at its prompts.
- Third party licenses ship in the zip as `THIRD_PARTY_NOTICES.txt`.

## Repository layout

- `site/`: the only folder Vercel publishes (`vercel.json`): `index.html` (the install and uninstall lines at https://getluma.nohelll.com), `script/install.ps1` (the installer), `script/uninstall.ps1` (the uninstaller), `script/version.ps1` (the version check) and `script/latest.json` (the newest build, read by `version.ps1` and by the app). Also the page's `assets/` (script, 3D scene, fonts), the icons (`favicon.svg`, `favicon.ico`, `apple-touch-icon.png`), the social card `og.png` and `brand/luma-app-icon.svg` (the logo above).
- Releases: the builds, published here by the CI of the private Luma repository.
