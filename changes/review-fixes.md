The package says which of its modules a program imports: each has an entry of its own, and `src/` is no longer one.
The frame of a dashboard and its Host refuse a key of the state they do not know, so that two versions never drop
one in silence.

### Changed: the package exports its entries, not `src/`

`bi-components/src/*` is no longer exported: a module of `src/` changes with the library, without notice. The ones a
program imports have an entry:

| Before | Now |
|---|---|
| `bi-components/src/dashboard.js` | `bi-components/dashboard` |
| `bi-components/src/answer.js` | `bi-components/answer` |
| `bi-components/src/dashboard_json.js` | `bi-components/dashboard-json` |
| `bi-components/src/measures.js` | `bi-components/measures` |
| `bi-components/src/connectors/measures_engine.js` | `bi-components/measures-engine` |
| `bi-components/src/connectors/sql_compiler.js` | `bi-components/sql` |
| `bi-components/src/connectors/host-bridge.js` | `bi-components/host-bridge` |
| `bi-components/src/conformance.js` | `bi-components/conformance` |
| `bi-components/src/json-schema.js` | `bi-components/json-schema` |
| `bi-components/src/manifest.js`, `validate.js`, `outputs/index.js` | `bi-components/manifest`, `bi-components/validate`, `bi-components/render`, as before |
| `bi-components/src/components/<file>.js` | `bi-components/components` (every component), or `bi-components/core` and `bi-components/tags/<tag>` for a [bundle of your own](docs/reference/bundle.md) |

Another module of `src/` is not part of the API: tell us which one you import, in an issue. The modules stay on the
site as before (`https://unytics.io/bi-components/src/...`), for a page that loads them without a build.

### Changed: a key of another version in the messages of a frame and its Host

| Before | Now |
|---|---|
| A `STATE_SYNC` with a key the frame does not know: the key ignored | The message is not read, and the frame reports it to the Host as a runtime error that names the key: `STATE_SYNC has "layout", which this version of BI Components does not read: the Host and the dashboard frame load different versions of it. Load the same version in both.` |
| A `FILTER_SET` with a key the Host does not know: the key ignored | Refused the same way: `Rejected FILTER_SET: FILTER_SET has "layout", ...` |
| `handle.setState({ layout: 'wide' })`, `embedDashboard(element, { state: { layout } })`, `handle.load(html, { layout })`: kept, and sent to the frame | Throws: `The state of a dashboard has filters, dateRange, options, view, variables, theme, not layout.` |

The keys are those of docs/reference/window-dashboard.md; the `contract` does not change. A key added later is
reported by both ends, instead of being lost between two versions.
