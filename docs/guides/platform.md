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

## 1. One endpoint for every app

Every app sends its queries to the same address, with the user's session or token:

``` html
<source-api url="https://measures.example.com/api/queries" credentials="include"></source-api>
```

One endpoint means one place for the rules. The engine reads who is looking from the session, never from the page; it applies row-level rules from the user, and an app can narrow them, never widen them. Named measures only is the safest mode for apps written by other teams: no SQL leaves the browser. An app that shows dashboards written by a model calls the same endpoint from its `resolveQuery`, so its model knows the same names. Apps on another domain need their origin in the CORS list: [One endpoint for every app](../reference/platform.md#one-endpoint-for-every-app).

## 2. A measure is defined once

A measure exists in the engine, and every reader gets it from there: the components from each answer (`meta.formats`, `meta.labels`), the validator and a model from the capabilities, people from the list you publish. Adding one is a change in the engine, and no app is deployed again. Removing one takes two steps: stop offering it, then remove it once no saved dashboard asks for it. [How a measure becomes visible](../reference/platform.md#how-a-measure-becomes-visible).

## 3. One theme file

Copy [`theme.css`](https://github.com/unytics/bi-components/blob/main/src/theme.css), set the values of your design system, and publish it where every app can load it:

``` css title="bi-components-theme.css"
:root {
  --bic-primary: #4f46e5;
  --bic-palette: #4f46e5, #f59e0b, #10b981, #ef4444, #8b5cf6, #06b6d4;
  --bic-font: Inter, system-ui, sans-serif;
}
```

A page loads it with a `<link>`, a sandboxed dashboard with the `resources` option. A change reaches every app at its next load, with no release: [One theme](../reference/platform.md#one-theme).

## 4. Versions, and the checks

Each app pins its version of BI Components; the engine follows the version of the contract, so apps on different versions talk to the same engine and move when they are ready. For each new version, your team reads the changelog, runs the validator on the dashboards apps saved, and runs the conformance suite against the engine:

``` bash
npx bi-components test-engine https://measures.example.com/api/queries
```

Each app runs the validator in its CI, against the capabilities of the engine, and sends its events to one place of yours: the queries the engine refused, by app, are where to start each week. [Upgrading](../reference/platform.md#upgrading), [Checks](../reference/platform.md#checks).

## What to give an app team

A short page in your own docs: the endpoint and how to get access, the theme file, the version to pin, the list of measures, the validator command and where to send the events. The steps an app team follows, from nothing to a dashboard: [A new app in a day](../reference/platform.md#a-new-app-in-a-day).
