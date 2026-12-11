# Cube · sandbox

The dashboard of the Cube example, as if written by someone else (a model, another user), in a frame with no network and no token. The page, the Host, asks Cube for each query of the frame, with the token of the viewer.

It runs on your machine, against the Cube of the site. The site runs the page that asks Cube from the browser: [open it live](https://unytics.io/bi-components/examples/cube/). Source: [backend](https://github.com/unytics/bi-components/tree/main/docs/examples/cube) · [sandbox](https://github.com/unytics/bi-components/tree/main/docs/examples/cube-sandbox) · [All examples](https://unytics.io/bi-components/examples/)

## What it is for

A dashboard you do not trust, on a semantic layer that applies its own rules: Cube sees a token, the frame never does. The guide: [A model in your app](https://unytics.io/bi-components/guides/model-in-your-app/).

## How it works

![The sandbox setup: the dashboard runs in a frame without network, the Host checks each query and asks the engine](https://unytics.io/bi-components/assets/diagrams/sandbox.svg)

1. `embedDashboard` puts `dashboard.html` in a sandboxed frame.
2. The frame asks for measures by name; the Host checks each query.
3. `resolveQuery` asks Cube through `createCubeEngine`, with the token of the viewer. Cube adds the countries of the token to every query.

## Run it locally

From the root of the repository:

```bash
npm ci && npm run build && npm run serve      # http://localhost:8000/docs/examples/cube-sandbox/
```

## Key files

| File | Role |
|---|---|
| `index.html` | The viewer menu, `createCubeEngine`, `embedDashboard`, `resolveQuery` |
| `dashboard.html` | The dashboard of the frame: tags and names of measures, no SQL |
