# FastAPI · 2 · B

The reference dashboard of the examples, as if written by someone else, in a sealed frame. The page, the Host, sends each query of the frame to a FastAPI server, with who is looking; the server applies the rights of that profile.

It runs on your machine; the site runs the backend version: [open it live](https://unytics.io/bi-components/examples/fastapi-direct/). Source: [backend](https://unytics.io/bi-components/examples/fastapi-direct/) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/fastapi-sandbox) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

A model writes the dashboard, your backend decides what each viewer sees. The guide: [A model in your app](https://unytics.io/bi-components/guides/model-in-your-app/).

## How it works

![The sandbox setup: the dashboard runs in a frame without network, the Host checks each query and your server answers](https://unytics.io/bi-components/assets/diagrams/sandbox.svg)

1. The page fetches `../data/dashboard.html` and gives it to `embedDashboard`, in a frame with no network.
2. The frame asks for measures by name. `resolveQuery` (`httpResolver` of the library) sends each query in its own `POST`, with the profile: each component draws as soon as its answer arrives.
3. The server of the playground answers `api/queries` on DuckDB, after the row-level security of the profile. In a real app it reads the viewer from the session.

## Run it locally

From the root of the repository, the server, then the page in a second terminal:

```bash
npm ci && npm run build && pip install -r docs/examples/server/requirements.txt
CORS_ORIGINS=http://127.0.0.1:8000 uvicorn server:app --app-dir docs/examples/server --port 8001
npm run serve      # http://127.0.0.1:8000/docs/examples/fastapi-sandbox/?api=http://127.0.0.1:8001/api/queries
```

## Key files

| File | Role |
|---|---|
| `index.html` | The profile menu, `embedDashboard`, `resolveQuery` |
| `../data/dashboard.html` | The reference dashboard: tags and names of measures, no SQL |
| `../server/` | The server of the playground, whose `api/queries` answers |

## Swap a piece

- **Your backend**: point `resolveQuery` to it; it must answer `{ "contract": 2, "columns", "rows", "meta" }` for each query (the [query contract](https://unytics.io/bi-components/reference/query-contract/)).
