<p><img src="site/brand/luma-app-icon.svg" width="72" height="72" alt="Luma logo"></p>

# Luma releases

Public Windows builds of Luma, a Windows 11 application that turns a phone video into a colored 3D point cloud, a mesh, a Gaussian splat and a floor plan, on your own PC. The source code is private; this repository only holds the builds, the install scripts and the website at https://getluma.nohelll.com.

## What it does

- Reconstruct a video into a colored point cloud, a Gaussian splat, or both (one choice: What to make).
- Build a mesh from the cloud and export it as PLY, OBJ, STL or GLB.
- Show a Gaussian splat in its own Splat tab with Luma's own renderer, in Preview, Full or Max quality.
- Set the scale from one known length or an AprilTag, measure distances, heights, paths and areas, and export a floor plan as PNG, SVG or DXF.
- Open PLY, OBJ, glTF, GLB and STL files in the viewer.
- Everything runs locally. Nothing is uploaded.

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
- Reconstruct needs an NVIDIA GPU of the Turing generation or newer (GeForce GTX 16, RTX 20 or newer) with at least 4 GB of video memory; the dense stage runs on it.
- The viewer needs a GPU with OpenGL 4.5. Without an NVIDIA GPU, Luma still opens and shows files.

## Notes

- These are development builds. The builds are not code signed yet, so Windows may show "Unknown publisher" on first start (More info, Run anyway).
- Sessions and settings live in `%LOCALAPPDATA%\Luma`; installing and updating never touch them, and uninstalling keeps them unless you say otherwise at its prompts.
- Third party licenses ship in the zip as `THIRD_PARTY_NOTICES.txt`.

## Repository layout

- `site/`: the only folder Vercel publishes (`vercel.json`): `index.html` (the website at https://getluma.nohelll.com), `script/install.ps1` (the installer), `script/uninstall.ps1` (the uninstaller), `script/version.ps1` (the version check) and `script/latest.json` (the newest build, read by `version.ps1` and by the app). Also the page's `assets/` (`page.js`, the 3D scene `scene.js`, the pictures of the app in `assets/app/`, the fonts), the icons (`favicon.svg`, `favicon.ico`, `apple-touch-icon.png`), the social card `og.png` and `brand/luma-app-icon.svg` (the logo above).
- Releases: the builds, published here by the CI of the private Luma repository.
