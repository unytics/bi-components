### Fixed

- The build on Windows: `npm run build` (and the Windows wheel of the Python package) failed while writing `dist/lib/`,
  the entries `manifest`, `validate`, `render`... taken for packages. 1.31.0 was not published for that reason: its
  changes are in this version.
