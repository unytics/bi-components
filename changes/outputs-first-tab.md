### Fixed

- The chat kit asks again what a person may do with an artifact each time a new version of it is saved: **Send** appears as soon as a version brings an output, without a reload.

### Changed: the tabs of the outputs from the first output

A page with one output tag shows its tabs, **Dashboard** then the output (Dashboard opens), in the chat, in `embedDashboard` and in a page of its own: it took two before. The value that asked for it is gone: `embedDashboard` refuses `outputs: 'always'`, and a page that still has it in its `<meta>` says so in the console.

``` js
// Before
embedDashboard(place, { outputs: 'always', ...options });   // or <meta name="bi-components-outputs" content="always">

// After: the default
embedDashboard(place, options);
```

To show the dashboard only: `outputs: false`, or `<meta name="bi-components-outputs" content="off">`, as before.
