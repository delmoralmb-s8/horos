## About this fork

This is a fork of [Horos](https://horosproject.org/), the free macOS DICOM
viewer (itself based on OsiriX). This fork focuses on **modernizing the
embedded Web Portal**:

- **Redesigned web portal** — dark theme built around Horos' own brand colors
  (cyan → blue gradient from the app icon), applied consistently across all
  19 HTML templates (login, study list, study/series view, admin pages, etc).
- **New Java-free DICOM viewer** — a [Cornerstone3D](https://www.cornerstonejs.org/)
  viewer running entirely in the browser, self-hosted (no CDN), consuming the
  WADO endpoint Horos already exposes. Includes stack scroll (mouse wheel +
  arrow keys), cine (play/pause), a frame-position scrubber, and thumbnails
  per series.
- **Native Weasis integration** — replaces the old JNLP/Java Web Start launch
  with a native `weasis://` deep link (Weasis 4.7.1, bundled JRE). For users
  who don't have Weasis installed yet, the correct installer (macOS ARM/Intel,
  Windows) is detected client-side and offered as a direct download, packaged
  inside `Horos.app` itself.
- **Compiles clean on Xcode 26 / macOS 26** — the vendored C++ dependencies
  (ITK, VTK, OpenJPEG) needed small patches to build with clang 21 / SDK 26.5;
  those three submodules point to patched forks under this same GitHub
  account (branch `horos-patches`) instead of upstream.

See [`roadmap.md`](roadmap.md) in this repo for the full running log of what
changed, why, and what's still in progress — including the App Sandbox
findings needed to get the Web Server and DICOM Listener working at all on
recent macOS.

None of this changes the native desktop viewer's DICOM handling — it's
additive work on top of the existing Web Portal and build system.

## Build instructions

### Prerequisites

1. `cmake` and `pkg-config` must be in the system's `PATH` or installed at `/opt/local/bin` (Intel) or `/opt/homebrew/bin` (Apple Silicon).
3. `git-lfs` must be in the installed (for VTK-m) (https://git-lfs.github.com/) 
4. Patience or a fast Mac, a full build takes from 5 minutes to 30 minutes.

### Build

1. Clone the repository: `git clone https://github.com/delmoralmb-s8/horos.git`

### Option 1 (GUI)

1. Open `Horos.xcodeproj` in Xcode
2. Build (Command+B)

### Option 2 (terminal)

1. Go to the project root directory
2. `make`

## Additional remarks

The project uses git submodules and depends on files that are in a zipped format.
The build process takes care of these dependencies, but you can invoke the steps manually:

- To unzip the binaries, you can build the target `Unzip Binaries`
- To initialize the submodules: `git submodule update --init --recursive`

For more information on this code, visit [horosproject.org](https://horosproject.org/get-involved/)
