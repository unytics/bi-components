---
budget: guide
---

# Semantic layers and hosted engines

<span class="setup__tag">Who answers the queries? C · A hosted engine</span>

Your measures are already defined in a semantic layer or a database. The tags ask for them by name, and the layer computes them as it defines them: no second copy of `revenue` to keep in sync. Who applies the rights depends on where the queries go.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/connect.svg"
</figure>

**Choose it when** your definitions live in Cube, a dbt project or Postgres. With only a CSV file or a warehouse table, a [file of measures](measures-and-sql.md#a-file-of-measures) is simpler; with an engine of your own, see [B · Your server](your-server.md). Cube and Supabase can answer the browser directly; MetricFlow and the dbt Semantic Layer always go through [your server](your-server.md).

| | Where the measures are defined | Who applies the rights | From the browser |
|---|---|---|---|
| [MetricFlow](#metricflow-and-the-dbt-semantic-layer), in your server | Your dbt project | Your server | No |
| [dbt Semantic Layer](#metricflow-and-the-dbt-semantic-layer) | Your dbt project, run by dbt | Your server | No |
| [Cube](#cube) | Cube's data model | Your server, or Cube with a token | Yes |
| [Supabase](#supabase) | A table of measures in Postgres | Row-level security | Yes |

The engines answer the same queries as a file of measures and refuse the same ones: a dashboard does not change when you switch.

- **MetricFlow**, in your server: no dependency on a hosted service, and it runs on DuckDB too. The cost is your warehouse's.
- **The dbt Semantic Layer**: your project already runs in dbt Cloud, with its credentials and caching. dbt bills each metric queried.
- **Cube**: your measures are already in Cube, or you want its caching, pre-aggregations and access policies.
- **Supabase**: the rights are already in Postgres, and each measure is one aggregate, or a ratio of two.

What each one needs and accepts: [The three engines](../reference/semantic-layers.md#which-one), [Supabase](../reference/supabase.md).

## MetricFlow and the dbt Semantic Layer

Your server answers with the Python package. MetricFlow writes the SQL and your connection runs it; the dbt Semantic Layer runs it in dbt's servers, on your warehouse. The rights are yours to add, on every query:

``` python
from bi_components import MetricFlowEngine   # or DbtSemanticLayerEngine, CubeEngine

engine = MetricFlowEngine("my_dbt_project", duckdb.connect("warehouse.duckdb"))

@app.post("/api/queries")
def queries(body: dict, user = Depends(current_user)):
    return engine.answer(body, rights={"country": user.countries})
```

An empty list of countries means no access, never no filter. The dbt Semantic Layer bills each metric queried: give it an allowlist. Install, arguments and names: [MetricFlow](../reference/semantic-layers.md#metricflow), [dbt Semantic Layer](../reference/semantic-layers.md#dbt-semantic-layer).

## Cube

Through your server, `CubeEngine(url, api_secret=...)` is the engine above: its `rights` filters add to Cube's own security, they do not replace it. From the browser, the page asks Cube itself, with a short token your backend signs for the viewer; Cube applies its own rules to every query, and a filter of the page cannot widen them (a filter the page adds itself is no security: the viewer can change it):

``` html
<source-cube url="https://cube.example.com/cubejs-api/v1" token-url="/cube-token"></source-cube>
<bar-chart measure="revenue" by="country"></bar-chart>
```

The browser never holds the secret: your backend signs `engine.page_token({"countries": user.countries})` (a `CubeEngine` with its `api_secret`), once every 15 minutes. In a sandbox, the Host holds the token and the frame never does. Detail: [From the browser](../reference/semantic-layers.md#from-the-browser), [In a sandboxed frame](../reference/semantic-layers.md#in-a-sandboxed-frame).

--8<-- "docs/examples/_cards/cube.md"

## Supabase

Your users sign in with Supabase Auth. The page sends names to one Postgres function, `bi.bi_query`, which builds the SQL from a table of measures you write and runs it as the signed-in user: the row-level security of your tables decides what each one sees. No backend of yours:

``` html
<source-supabase url="https://abcdefgh.supabase.co" anon-key="sb_publishable_..."></source-supabase>
<score-card measure="revenue" compare="year"></score-card>
```

Install in five steps, the keys, the audit and the limits: [Supabase](../reference/supabase.md).

--8<-- "docs/examples/_cards/supabase.md"

## Go further

| To | See |
|---|---|
| What the engines answer and refuse | [What they answer](../reference/semantic-layers.md#what-they-answer) |
| Why the dbt Semantic Layer has no browser connector | [Security](../reference/semantic-layers.md#why-there-is-no-connector-for-the-browser) |
| Another layer | [Write a connector](write-a-connector.md) |
| Give an engine a user or a token instead of filters | [Rights](../reference/python/engines.md#rights) |
| Run Cube on your machine | [Cube · 1 · B](../examples/code/cube.md) |
