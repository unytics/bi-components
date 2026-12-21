### Fixed

- The release pushes nothing to `main`, no tag and publishes nothing until the commit of the release has passed its
  tests and the wheels of the six platforms: it waits on a branch `release/<version>`, then `main` is fast-forwarded to
  it. A run that failed can be run again with the same version.
- The version bump never changes the files of `tests/` (a fixture rewritten by the bump broke a release), and its unit
  test rehearses the bumps to the next patch, minor and major, the check of the release at the new version included.
