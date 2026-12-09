# Many apps, one engine

This page is for the team that runs the metrics engine, and wants other teams to put dashboards in their apps without its help: a store app, a back office, an assistant. Each app team writes tags. Your team keeps five things in one place: the engine, the measures, the theme, the version and the checks.

``` text
                    ┌──────────────┐
  Store app    ───► │              │
  Back office  ───► │  /api/queries │ ───► your engine ───► warehouse
  Assistant    ───► │              │
                    └──────────────┘
        theme.css, the measures, a pinned version: one copy, your team's
```

| Your team | Each app team |
|---|---|
| One endpoint of the engine, its access rules | A page, or a component, with the tags |
| The measures: names, labels, formats, synonyms | Which measures to show, and where |
| The theme file | Nothing: it loads the file |
| The version of BI Components, and when to upgrade | Its own pinned version, upgraded when ready |
| The checks: the contract, the validator | The validator in its CI |

## A new app in a day

The steps an app team follows, from nothing to a dashboard on the shared engine:

1. **Install, at the version you publish.**

    ``` bash
    npm install --save-exact bi-components@1.10.0
    ```

2. **Load the theme.** In `index.html`, or the root layout:

    ``` html
    <link rel="stylesheet" href="https://design.example.com/bi-components-theme.css">
    ```

3. **Write the page.** With the [React or Vue components](frameworks.md#react-and-vue-components), or the tags in any framework:

    ``` jsx
    import { Dashboard, SourceApi, PeriodFilter, ScoreCard, BarChart } from 'bi-components/react';

    export function StorePerformance({ getToken }) {
      return (
        <Dashboard onEvent={(event) => navigator.sendBeacon('/api/events', JSON.stringify({ ...event, app: 'store-app' }))}>
          <SourceApi url="https://metrics.example.com/api/queries" credentials="include"
                     headers={() => ({ authorization: `Bearer ${getToken()}` })} />
          <PeriodFilter presets="30d,90d,ytd" default="30d" />
          <ScoreCard title="Revenue" measure="revenue" compare="year" />
          <BarChart measure="revenue" by="region" />
        </Dashboard>
      );
    }
    ```

4. **Check it in CI**, against the names the engine knows:

    ``` bash
    curl -s -X POST https://metrics.example.com/api/queries -H 'content-type: application/json' \
      -d '{"queries": {"c": {"mode": "capabilities"}}}' | jq '.answers.c' > capabilities.json
    npx bi-components validate src/pages/store-performance.html --setup backend --capabilities capabilities.json
    ```

    The validator reads HTML. For JSX, keep the tags of a page in an `.html` file the component imports, or validate the dashboards an app saves (see [Upgrading](#upgrading)).

5. **Ask for access**: the app's origin added to the CORS list of the endpoint, and the roles of its users mapped to rights in the engine.

Nothing else is needed from your team. The rest of this page is what your team sets up once, so that these steps work.

## One endpoint for every app

Every app sends its queries to the same address: `<source-api url="https://metrics.example.com/api/queries">`. One endpoint means one place for the rules:

- **Who is looking.** The engine reads the user from the session or the token, never from the page: see [Who is looking](backend.md#who-is-looking). Apps on another domain use `credentials="include"` (cookies) or `headers` (a token), and the endpoint allows their origins with CORS.
- **What they may see.** Row-level rules, in the engine, from the user. An app can narrow with `body` (a workspace, a store), never widen.
- **What a query may ask.** Named measures and dimensions only (`semantic` mode) is the safest choice for apps written by other teams: no SQL leaves the browser. See [What your server must check](query-engine.md#what-your-server-must-check).

An app that shows dashboards written by a model (a [sandbox](sandbox.md)) calls the same endpoint from its `resolveQuery`. The [conversation loop](generative-ai.md#the-conversation-loop) writes, checks and corrects those dashboards: give it the same measures, so every app's model knows the same names.

``` js
const resolveQuery = async (spec) => {
  const response = await fetch('https://metrics.example.com/api/queries', {
    method: 'POST', credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ queries: { q: spec } }),
  });
  return (await response.json()).answers.q;   // { rows, meta }, or { error }
};
```

The engine is the boundary, for every app: the checks in the browser are a first line, not the rule. See the [security model](security.md).

## How a measure becomes visible

A measure exists once, in the engine. Every reader gets it from there:

| Reader | Gets the measure from | When |
|---|---|---|
| The components | The answer: `meta.formats`, `meta.labels` | Each query |
| The validator | The capabilities: `--capabilities`, or `validateDashboard(html, { capabilities })` | Each check |
| A model | The dictionary of the capabilities, as text | Each prompt |
| A person writing a page | The list your team publishes | When they write |

So adding a measure is one change in the engine. No app is deployed again:

1. Add it to the engine. With a [file of measures](measures-and-sql.md#a-file-of-measures), one entry: its `sql`, `label`, `format`, `description` and `synonyms`.
2. The engine answers it in `{ "mode": "capabilities" }` (the engines of the Python package do it from the file). See [Capabilities](query-engine.md#capabilities).
3. Apps that ask the capabilities at start, or in their CI, know it. A model that gets them in its prompt can use it the same day.

Publish the list for people too. `model.prompt_text()` (Python) or `measuresText(model)` (JavaScript) writes it from the file of measures: put it in the README of the shared engine.

**Remove a measure** in two steps: first stop offering it (drop it from the capabilities, keep answering it), then remove it once no saved dashboard uses it. The [events](evals.md#observability) of the apps say which measures are still asked for.

## One theme { #one-theme }

The look of every dashboard, in every app, comes from one CSS file: the colors, the palette of the charts, the font, the corners. Copy [`theme.css`](https://github.com/unytics/bi-components/blob/main/src/theme.css), set the values of your design system, and publish it where every app can load it: your CDN, or a small package of your design system.

``` css title="bi-components-theme.css"
:root {
  --bic-primary: #4f46e5;
  --bic-palette: #4f46e5, #f59e0b, #10b981, #ef4444, #8b5cf6, #06b6d4;
  --bic-font: Inter, system-ui, sans-serif;
}
:root[data-theme="dark"] {
  --bic-bg: #111827;
  --bic-fg: #f3f4f6;
}
```

| Where | How it is loaded |
|---|---|
| A page of an app | `<link rel="stylesheet" href=".../bi-components-theme.css">` |
| A sandboxed dashboard | `embedDashboard(container, { resources: ['.../bi-components-theme.css'] })`, or the `resources` prop of `SandboxedDashboard` |
| A page that uses daisyUI | The five lines that map its colours to the `--bic-*` variables: see [Colors](customization.md#colors). |

The page around the components (the grid, the card of each chart) is `layout.css`, which a Host gives every frame unless `layout: false`. An app with its own design system overrides its rules or leaves it out: see [Layout](layout.md#make-it-yours).

A sandboxed frame loads only the files listed in `resources`, and the server of the file must send `Access-Control-Allow-Origin`. Every variable is listed in [Theme, formats, language](customization.md#the-theme-file).

A change to the file reaches every app at its next load, with no release. To try a change on one app first, publish it under a new name and point that app to it.

## Versions

Two numbers, which move apart:

| | What it is | Who chooses |
|---|---|---|
| The version of BI Components | `1.10.0`: the tags, the components, the validator | Each app, pinned |
| The version of the contract | `"1"`: what a query and an answer look like ([schemas](query-engine.md#the-contract)) | The engine says it in its capabilities |

**Pin the version in each app**, exactly: `--save-exact` with npm, or the version in the address of a CDN (`https://cdn.jsdelivr.net/npm/bi-components@1.10.0/dist/bi-components.js`). An app then changes only when its team decides. Until 2.0.0, a minor version may change the tags: see [Install and versions](install.md#versions).

**The engine follows the contract, not the library.** Apps on 1.9.0 and on 1.10.0 talk to the same engine, as long as both use contract `"1"`. A new contract version is said in the changelog, before any app needs it: upgrade the engine first, then the apps.

**Publish the version you support**, in the README of the shared engine: "BI Components 1.10.0, contract 1". A new app starts there.

## Upgrading

For your team, once per version of BI Components:

1. Read the changelog: its "Breaking" section lists what changes, and how the validator names it.
2. Run the validator, at the new version, on the dashboards that apps saved (those written by a model, or by users). The removed and renamed attributes are reported with their new form:

    ``` bash
    for file in saved-dashboards/*.html; do
      npx bi-components@1.10.0 validate "$file" --setup sandbox --capabilities capabilities.json || echo "$file"
    done
    ```

3. Run the [conformance suite](query-engine.md#test-your-engine) against the engine: `npx bi-components@1.10.0 test-engine https://metrics.example.com/api/queries`. It sends the queries the components send and checks each answer against the [contract](query-engine.md#the-contract).
4. Publish the new version in the README of the engine, with what apps must change.

For each app team, when they are ready: bump the pinned version, run the validator in CI, look at the pages. Nothing forces two apps to move together.

## Checks

| Check | Who runs it | What it catches |
|---|---|---|
| [The conformance suite](query-engine.md#test-your-engine): `npx bi-components test-engine <address>` | Your team, in the CI of the engine | An answer of the wrong shape, a sort or a limit not applied, a comparison not named, a batch that fails as a whole |
| [Capabilities](query-engine.md#capabilities) | The engine answers, every app reads | A mode, a comparison or a param the engine refuses, before a viewer sees it |
| [The validator](api.md#validatedashboardhtml-options) | Each app, in CI; a Host, before it shows a generated dashboard | A wrong attribute, an unknown measure, a tag not closed |
| [Events](evals.md#observability) | Each app sends them to one place | Queries refused in production, slow first figures, dashboards with errors |

Ask every app to send its events to one endpoint of yours, with the name of the app: `onEvent` of a Host, `bic:event` of a page, or the `Dashboard` component. The queries refused by the engine, by app, are where to start each week.

## What to give an app team

A short page in your own docs, with:

- the address of the endpoint, and how to get access (CORS, roles);
- the address of the theme file;
- the version to pin, and the contract it follows;
- the list of measures and dimensions (written by `prompt_text()`);
- the command of the validator, with the address of the capabilities;
- where to send the events.

With it, the steps of [A new app in a day](#a-new-app-in-a-day) need nobody from your team.
