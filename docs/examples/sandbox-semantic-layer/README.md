# Named measures · sandbox

A Host page and a dashboard written by a model, in a sealed frame. The dashboard asks for measures by name; the Host checks each query and answers it with the rights of the profile. A log shows every message between the frame and the Host.

[Open live](https://unytics.io/bi-components/examples/sandbox-semantic-layer/). [Source](https://github.com/unytics/bi-components/tree/main/docs/examples/sandbox-semantic-layer) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

See the sandbox at work: change the profile, pick the hostile dashboard, read the messages. The engine is a mock in JavaScript, to keep the example a static page; in production it runs on your server. The guide: [A model in your app](https://unytics.io/bi-components/guides/model-in-your-app/).

## How it works

![The sandbox setup: the dashboard runs in a frame without network, the Host checks each query and answers it](https://unytics.io/bi-components/assets/diagrams/sandbox.svg)

1. `embedDashboard` puts the HTML of a preset in a frame with no network. The presets are dashboards as a model writes them: names of measures, no `table`, sometimes a script that talks to `window.dashboard`.
2. `host.js` decides what the profile may see: `validateTableSpec` refuses table mode, `restrictFilters` narrows the filters. Named queries (`dashboard.query('region_profile')`) keep their definition in the Host.
3. `mock_semantic_backend.js` answers, on fake data generated in memory: 50 stores over 24 months.

## Run it locally

From the root of the repository:

```bash
npm ci && npm run build && npm run serve      # http://localhost:8000/docs/examples/sandbox-semantic-layer/
```

## Key files

| File | Role |
|---|---|
| `index.html` | The controls, the frame, the log of messages |
| `host.js` | The Host: the profiles, the checks, `resolveQuery` |
| `mock_semantic_backend.js` | The engine: a dictionary of measures on fake data |
| `presets.js` | The dashboards a model could write, the hostile one included |

## Swap a piece

- **A real engine**: replace the mock by a call to your server ([FastAPI · sandbox](https://unytics.io/bi-components/examples/code/fastapi-sandbox/)) or to Cube ([Cube · sandbox](https://unytics.io/bi-components/examples/code/cube-sandbox/)).
- **SQL instead of names**: [Direct SQL · sandbox](https://unytics.io/bi-components/examples/code/sandbox-direct-queries/).
