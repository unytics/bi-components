A dashboard and its outputs can now say what the figures say: one script, run by the page and by every output.

### Added

- `<script type="dashboard">`: a script that asks any query with `await dashboard.query(spec)` and writes the page with the standard `document`, in the dashboard and in every output (email, Teams, Slack, Google Chat, Excel, PNG): a title, a list, a section shown or not, a chart per value, the subject of the email. It runs again when a filter changes, on the page as it was written, and the dashboard changes only where the result differs. On a server it runs in QuickJS, with no file, network nor process ([guide](docs/guides/outputs.md#dashboard-script), [reference](docs/reference/outputs.md#dashboard-script)).
- `window.dashboard` has `format(value, format)` and `escape(text)`.
- `planOutputs(html, { answers })`, `bi-components render plan --answers` and `Plan.next(answers)` in Python give the queries still missing, for a page whose script asks some. `Artifact.render`, the schedules and the tabs of the outputs do it by themselves.
- The validator warns when an ordinary script changes a page that has an output (`script-not-in-outputs`): the outputs do not run it.

- An output refuses a link a dashboard script writes unless its host is in `linkHosts` (`link_hosts`, `--link-host`): an address could carry figures to another site ([security](docs/reference/security-controls.md#outputs)).
- A visual of the conversation (`show_dashboard`, `frozenOnly`) refuses a dashboard script (`frozen-script`).

### Changed: `planOutputs` returns a promise

A dashboard script runs in the plan. In Node, add `await`; the plan has a new key, `complete`, false while the script asks more queries. A page without a script takes one plan, as before.

``` js
const plan = planOutputs(html, { today });        // before
const plan = await planOutputs(html, { today });  // now
```

### Fixed

- The tabs of the outputs no longer appear twice when an output changes while they load.
