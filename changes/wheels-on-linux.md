Every wheel of the Python package is now built on one Linux machine, from the official Node binaries of each platform
(Node 22, at a version pinned with the sha256 of each binary), with the renderer of the outputs injected: a release
no longer waits for a macOS or Windows runner. The macOS executables are signed ad hoc, as before. Each wheel is
still tested on a machine of its platform every week.

### Added

- A wheel for Windows on ARM64 (`win_arm64`): `pip install bi-components` there renders the outputs without Node.
- The release checks that each platform wheel holds exactly the files of the pure wheel, with the same bytes, and the
  renderer built for its platform; it fails otherwise.
