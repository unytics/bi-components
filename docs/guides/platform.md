---
budget: guide
---

# Many apps, one engine

When several teams want dashboards in their apps, a store app, a back office, an assistant, each app team writes tags and your team keeps five things in one place: the endpoint, the measures, the theme, the version and the checks. A new app then needs nobody from your team.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/platform.svg"
</figure>

| Your team | Each app team |
|---|---|
| One endpoint of the engine, its access rules | A page, or a component, with the tags |
| The measures: names, labels, formats, synonyms | Which measures to show, and where |
| The theme file | Nothing: it loads the file |
| The version of BI Components, and when to upgrade | Its own pinned version, upgraded when ready |
| The checks: the contract, the validator | The validator in its CI |

## A new app in a day

The steps an app team follows, from nothing to a dashboard on the shared engine.

1. **Install, at the version you publish.**

    ``` bash
    npm install --save-exact bi-components@1.23.0
    ```

2. **Load the theme** your team publishes, in `index.html` or the root layout: `<link rel="stylesheet" href="https://design.example.com/bi-components-theme.css">`. A sandboxed dashboard gets it with the `resources` option of the Host.

3. **Write the page**, with the [React or Vue components](../reference/frameworks.md#react-and-vue-components), or the tags in any framework. Every app sends its queries to the same endpoint, with the user's session or token, and its events to one place of yours:

    ``` jsx
    import { Dashboard, SourceApi, PeriodFilter, ScoreCard, BarChart } from 'bi-components/react';

    export function StorePerformance() {
      return (
        <Dashboard onEvent={(event) => navigator.sendBeacon('/api/events', JSON.stringify({ ...event, app: 'store-app' }))}>
          <SourceApi url="https://measures.example.com/api/queries" credentials="include" />
          <PeriodFilter presets="30d,90d,ytd" default="30d" />
          <ScoreCard title="Revenue" measure="revenue" compare="year" />
          <BarChart measure="revenue" by="region" />
        </Dashboard>
      );
    }
    ```

4. **Check it in CI**, against the names the engine knows. The validator reads HTML: for JSX, keep the tags of a page in an `.html` file the component imports.

    ``` bash
    curl -s -X POST https://measures.example.com/api/queries -H 'content-type: application/json' \
      -d '{"queries": {"c": {"contract": 2, "mode": "capabilities"}}}' | jq '.answers.c' > capabilities.json
    npx bi-components validate src/pages/store-performance.html --setup backend --capabilities capabilities.json
    ```

5. **Ask for access**: the app's origin added to the CORS list of the endpoint, and the roles of its users mapped to rights in the engine.

Nothing else is needed from your team. What follows is what your team sets up once, so that these steps work.

## One endpoint, one place for the rules

The engine reads who is looking from the session or the token, never from the page ([Who is looking](your-server.md#3-who-is-looking)); it applies row-level rules from the user, and an app can narrow them with `body`, never widen them. Named measures only is the safest mode for apps written by other teams: no SQL leaves the browser ([What your server must check](../reference/query-contract.md#what-your-server-must-check)). An app that shows dashboards written by a model calls the same endpoint from its `resolveQuery`, so its model knows the same names.

## A measure is defined once

A measure exists in the engine, and every reader gets it from there: the components from the `columns` of each answer (`label`, `format`, `variation`), the validator and a model from the [capabilities](../reference/query-contract.md#capabilities), people from the list you publish (`python -m bi_components measures` writes it from a [file of measures](measures-and-sql.md#a-file-of-measures)). Adding one is a change in the engine, and no app is deployed again. Removing one takes two steps: stop offering it in the capabilities while still answering it, then remove it once the [events](../reference/evals.md#observability) show no dashboard asks for it.

## One theme file

Copy [`theme.css`](https://github.com/unytics/bi-components/blob/main/src/theme.css), set the values of your design system, and publish it where every app can load it: your CDN, or a small package of your design system. Its server must send `Access-Control-Allow-Origin` for sandboxed frames. A change reaches every app at its next load, with no release; to try one on a single app first, publish it under a new name. Every variable: [Theme, layout and language](../reference/theme.md).

## Versions and checks

Each app pins its version of BI Components; the engine follows the version of the contract, so apps on different versions talk to the same engine and move when they are ready. Publish the version you support in the README of the engine, "BI Components 1.23.0, contract 2": a new app starts there. For each new version, your team follows [Upgrading](../reference/install.md#upgrading): the changelog, the validator on the dashboards apps saved, the conformance suite against the engine.

The checks, and who runs them: your team runs [`test-engine`](../reference/cli.md#test-engine) in the CI of the engine; each app runs [`validate`](../reference/cli.md#validate) in its CI, and a Host before it shows a generated dashboard; every app sends its [events](../reference/evals.md#observability) to one place, with its name. The queries the engine refused, by app, are where to start each week.

## What to give an app team

A short page in your own docs, with what the steps above need: the endpoint and how to get access, the theme file, the version to pin, the list of measures, the validator command and where to send the events.
