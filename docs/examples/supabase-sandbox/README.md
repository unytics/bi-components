# Supabase · sandbox

The Supabase demo, with its dashboard in a sandboxed frame: the dashboard could be written by a model. The page signs in, then answers each query of the frame by calling `bi.bi_query` with the JWT of the user. No server of ours.

The site runs the static version: [open it live](https://unytics.io/bi-components/examples/supabase/). Source: [static](https://github.com/unytics/bi-components/tree/main/docs/examples/supabase) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/supabase-sandbox) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

A dashboard you do not trust, on data protected by row-level security: the frame has no network and never sees the token. The guide: [A model in your app](https://unytics.io/bi-components/guides/model-in-your-app/).

## How it works

![The sandbox setup: the dashboard runs in a frame without network, the Host checks each query and answers it](https://unytics.io/bi-components/assets/diagrams/sandbox.svg)

1. `embedDashboard` puts `dashboard.html` in a frame with no network. It is the marked part of `supabase/index.html`, copied: the same dashboard.
2. The frame asks for measures by name. The page, the Host, checks each query and calls `bi.bi_query` with the token of the signed-in account.
3. Postgres applies the policy of the store, as in the static version.

## Run it locally

Set up the project as for [`supabase`](https://unytics.io/bi-components/examples/code/supabase/), put its URL and publishable key in `config.js`, then from the root of the repository:

```bash
npm ci && npm run build && npm run serve      # http://localhost:8000/docs/examples/supabase-sandbox/
```

## Key files

| File | Role |
|---|---|
| `index.html` | The sign-in, `embedDashboard`, `resolveQuery` on `bi.bi_query` |
| `dashboard.html` | The dashboard of the frame, the same as the static page |
| `accounts.js`, `config.js` | Copies, so that the folder stands alone (`config.js` empty) |
