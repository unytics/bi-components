"""The MCP server of the example, through the in-memory client of FastMCP: the tools and their _meta.ui, the resource
and its policy, query_data, show_dashboard with the entries of state (frozen figures only), run_queries,
save_artifact and the page of a saved artifact (a Host), the data moved to end yesterday.

    pytest docs/examples/server          # from the root of the repository, with requirements.txt installed
"""

from __future__ import annotations

import asyncio
import datetime
import json
import os
import re
import sys
from pathlib import Path

import pytest
from bi_components.mcp_app import library_version
from fastmcp import Client

# Today, for the server: the orders end on 30 November 2026, so their dates are not moved and the figures below hold
os.environ["DEMO_TODAY"] = "2026-12-01"
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import demo_data  # noqa: E402
import server  # noqa: E402
import tools  # noqa: E402

URI = "ui://bi-components/dashboard.html"


def run(steps):
    """Runs `steps(client)` with a client of the server, in memory."""
    async def main():
        async with Client(server.app.state.mcp) as client:
            return await steps(client)
    return asyncio.run(main())


def call(name: str, arguments: dict):
    return run(lambda client: client.call_tool_mcp(name, arguments))


def query(**arguments) -> tuple[str, dict]:
    """query_data: the name of the result and the extract the model reads."""
    result = call("query_data", arguments)
    assert not result.is_error, result.content[0].text
    extract = json.loads(result.content[0].text.split("\n")[0])
    return extract["id"], extract


def state_entries(html: str) -> dict[str, dict]:
    return {match.group(1): json.loads(match.group(2)) for match in re.finditer(r'<script type="application/json" data-bi-state="(q_[0-9a-f]{8})">(.*?)</script>', html)}


def test_the_tools_and_their_audience():
    tools = {tool.name: tool.model_dump(by_alias=True, exclude_none=True) for tool in run(lambda client: client.list_tools())}
    assert sorted(tools) == ["bi_components_reference", "query_data", "run_queries", "save_artifact", "show_dashboard"]
    assert all(tool["annotations"]["readOnlyHint"] for name, tool in tools.items() if name != "save_artifact")
    assert tools["show_dashboard"]["_meta"]["ui"] == {"resourceUri": URI, "visibility": ["model", "app"]}
    # run_queries is for a Claude artifact, which only sees what the model sees; the MCP App never calls it
    assert "ui" not in tools["run_queries"].get("_meta", {})
    assert "not by the model" in tools["run_queries"]["description"] and "query_data" in tools["run_queries"]["description"]
    assert "ui" not in tools["query_data"].get("_meta", {})
    # save_artifact writes: not read-only, for the model only, and only when the person asks
    assert tools["save_artifact"]["annotations"]["readOnlyHint"] is False
    assert tools["save_artifact"]["_meta"]["ui"] == {"visibility": ["model"]}
    assert "only when the person asks" in tools["save_artifact"]["description"]
    assert "same HTML" in tools["save_artifact"]["description"]
    assert "show_artifact" not in json.dumps(tools)


def test_the_resource_and_its_policy():
    listed = run(lambda client: client.list_resources())
    # The server, and jsDelivr: a result is shown with the version of the library that checked it
    domains = ["http://localhost:8080", "https://cdn.jsdelivr.net"]
    assert [resource.model_dump(by_alias=True, exclude_none=True)["_meta"]["ui"] for resource in listed] == [{"csp": {"resourceDomains": domains}, "prefersBorder": False}]
    content = run(lambda client: client.read_resource(URI))[0]
    assert content.mime_type == "text/html;profile=mcp-app"
    assert content.meta["ui"]["csp"] == {"resourceDomains": domains}
    # The interface loads the library from the server itself, under the MCP endpoint
    assert 'import { showMcpDashboard } from "http://localhost:8080/mcp/static/bi-components-host.js";' in content.text
    # Each dashboard gets layout.css and Inter next to bi-components.js, as every frame of embedDashboard (the origin of
    # resourceDomains covers them), and keeps the look of the library: not the colours and the font of the client
    options = json.loads(re.search(r"showMcpDashboard\(document\.getElementById\('dashboard'\), (.*)\);", content.text).group(1))
    assert options["resources"] == []
    assert options["hostStyles"] is False
    # The version of the files of the server: a result of this version is shown with them
    assert options["version"] == library_version()


def test_the_files_the_interface_loads_are_served_with_cors():
    from fastapi.testclient import TestClient
    client = TestClient(server.app)
    for path, kind in [("bi-components-host.js", "javascript"), ("layout.css", "text/css"), ("inter.woff2", "font/woff2"), ("conversation.css", "text/css")]:
        response = client.get(f"/mcp/static/{path}")
        assert response.status_code == 200, path
        assert kind in response.headers["content-type"], path
        assert response.headers["access-control-allow-origin"] == "*"
    # The look of the Hosts (the page of a saved artifact, the playground) declares Inter, next to it
    assert '@font-face { font-family: "Inter"' in client.get("/mcp/static/conversation.css").text


def test_the_reference():
    text = call("bi_components_reference", {}).content[0].text
    assert "# BI Components: tags and attributes" in text
    assert 'table="q_...", with by and measure naming its columns' in text
    assert "- avg_order_value: Average order value, eur." in text
    assert "- orders: date, country, category, channel, customer_type, quantity, revenue, discount" in text
    assert "Today is 2026-12-01: the data end yesterday, 2026-11-30." in text
    assert f"bi-components@{library_version()}/dist/bi-components.js" in text
    assert "save_artifact, with the same HTML" in text


NOVEMBER = 58246.98   # the revenue of November 2026


def test_query_data_gives_an_extract_and_a_name_and_keeps_the_whole_result():
    name, extract = query(measures=["revenue", "orders"], by=["country"], period=["2026-11-01", "2026-11-30"], sort="revenue desc")
    assert re.fullmatch(r"q_[0-9a-f]{8}", name)
    assert extract["row_count"] == 5
    assert extract["rows"][0] == {"country": "France", "revenue": pytest.approx(19113.91), "orders": 74}
    # The totals of the selection, as the engine computes them: November 2026
    assert extract["totals"]["revenue"] == pytest.approx(NOVEMBER) and extract["totals"]["orders"] == 210
    assert [column["name"] for column in extract["columns"]] == ["country", "revenue", "orders"]
    # The same question, the same name
    assert query(measures=["revenue", "orders"], period=["2026-11-01", "2026-11-30"], sort="revenue desc", by=["country"])[0] == name
    # At most 20 rows for the model; the server keeps them all
    daily, extract = query(measures=["revenue"], time="day", period=["2026-11-01", "2026-11-30"])
    assert extract["row_count"] == 30 and len(extract["rows"]) == 20
    assert len(server.results.get(daily)["rows"]) == 30


def test_query_data_with_sql_checked_by_check_view():
    name, extract = query(sql="select c.region, sum(o.revenue) / count(*) as basket from orders o join countries c using (country) "
                                "where o.date between '2026-11-01' and '2026-11-30' group by c.region order by c.region")
    assert [row["region"] for row in extract["rows"]] == ["Central", "North-West", "South"]
    assert extract["columns"][0] == {"name": "region", "type": "text"}
    refused = call("query_data", {"sql": "select * from read_csv('/etc/passwd')"})
    assert refused.is_error and "table function" in refused.content[0].text
    assert call("query_data", {"measures": ["profit"]}).is_error


def test_query_data_refuses_a_result_too_big():
    refused = call("query_data", {"sql": "select * from orders"})
    assert refused.is_error and "more than 2000 rows" in refused.content[0].text


def test_show_dashboard_writes_the_entries_of_the_results_it_cites_only():
    countries, _ = query(measures=["revenue"], by=["country"], period=["2026-11-01", "2026-11-30"])
    categories, _ = query(measures=["avg_order_value"], by=["category"], period=["2026-11-01", "2026-11-30"])
    other, _ = query(measures=["orders"], period=["2026-11-01", "2026-11-30"])
    forged = '<script type="application/json" data-bi-state="%s">{"columns":[],"rows":[{"revenue":1}]}</script>' % countries
    html = f'<bar-chart table="{countries}" by="country" measure="revenue"></bar-chart>\n<data-table table="{categories}" by="category" measure="avg_order_value"></data-table>\n{forged}'
    result = call("show_dashboard", {"html": html, "title": "November"})
    assert not result.is_error, result.content[0].text
    shown = result.structured_content["html"]
    entries = state_entries(shown)
    assert sorted(entries) == sorted([countries, categories])
    assert other not in shown
    assert sum(row["revenue"] for row in entries[countries]["rows"]) == pytest.approx(NOVEMBER)
    assert entries[countries]["meta"]["computed_at"]
    assert '{"revenue":1}' not in shown
    # The version of the library that checked it, for the interface to show it with that version later
    assert result.structured_content["version"] == library_version()
    # The model reads a summary, not the data
    text = result.content[0].text
    assert "2 components" in text and countries in text and "removed" in text
    assert "19113" not in text


# The year before and the year after, by country: a result whose columns the model names with labels of its own
COMPARISON = """select country,
  sum(revenue) filter (where date between '2025-09-01' and '2025-11-30') as ca_2025,
  sum(revenue) filter (where date between '2026-09-01' and '2026-11-30') as ca_2026,
  ca_2026 / ca_2025 - 1 as evolution
from orders group by country"""


def test_column_as_label_on_a_result_as_a_model_writes_it():
    name, extract = query(sql=COMPARISON)
    assert [column["name"] for column in extract["columns"]] == ["country", "ca_2025", "ca_2026", "evolution"]
    html = (
        f'<bar-chart table="{name}" by="country" measure="ca_2025 as CA 2025, ca_2026 as CA 2026, evolution as Évolution" '
        'format="CA 2025:eur, CA 2026:eur, Évolution:pct:line:right" sort-by="ca_2026 desc" height="320px"></bar-chart>\n'
        f'<data-table table="{name}" by="country" measure="ca_2025 as CA 2025, ca_2026 as CA 2026, evolution as Évolution" '
        'format="CA 2025:eur:bar, CA 2026:eur:bar, Évolution:pct" sort-by="ca_2026 desc"></data-table>'
    )
    result = call("show_dashboard", {"html": html})
    assert not result.is_error, result.content[0].text
    entry = state_entries(result.structured_content["html"])[name]
    assert [row["country"] for row in entry["rows"]] == [row["country"] for row in extract["rows"]]
    # A label never stands for a column the result does not have
    refused = call("show_dashboard", {"html": f'<bar-chart table="{name}" by="country" measure="margin as Marge"></bar-chart>'})
    assert refused.is_error and "has no column margin as Marge. Its columns: country, ca_2025, ca_2026, evolution" in refused.content[0].text


def test_a_result_of_two_columns_of_grain_is_drawn_by_both():
    name, _ = query(measures=["revenue"], by=["country"], time="month", period=["2026-09-01", "2026-11-30"])
    assert not call("show_dashboard", {"html": f'<data-table table="{name}" by="country, date" measure="revenue as CA"></data-table>'}).is_error
    refused = call("show_dashboard", {"html": f'<bar-chart table="{name}" by="country" measure="revenue"></bar-chart>'})
    assert refused.is_error and "by must name date too" in refused.content[0].text


def test_a_result_no_longer_in_memory_is_computed_again_from_its_query():
    name, _ = query(measures=["revenue"], by=["country"], period=["2026-10-01", "2026-10-31"])
    first = server.results.forget(name)
    result = call("show_dashboard", {"html": f'<bar-chart table="{name}" by="country" measure="revenue"></bar-chart>'})
    assert not result.is_error
    assert state_entries(result.structured_content["html"])[name]["rows"] == first["rows"]


@pytest.mark.parametrize("html", [
    '<bar-chart measure="revenue" by="country"></bar-chart>',
    '<period-filter></period-filter>\n<bar-chart measure="revenue" by="country" compare="year"></bar-chart>',
    '<source-view name="web" date-column="date">select date, country, revenue from orders</source-view>\n<bar-chart table="web" measure="sum(revenue)" by="country"></bar-chart>',
])
def test_show_dashboard_refuses_a_live_dashboard(html):
    result = call("show_dashboard", {"html": html})
    assert result.is_error and result.structured_content is None
    text = result.content[0].text
    assert "reads no result of query_data" in text
    assert "call query_data, then cite its result" in text and "Claude artifact" in text


def test_show_dashboard_refuses_any_filter_even_next_to_a_live_component():
    name, _ = query(measures=["revenue"], by=["country"], period=["2026-11-01", "2026-11-30"])
    for html in [
        f'<value-filter dimension="country" choices="France, Spain"></value-filter>\n<bar-chart table="{name}" by="country" measure="revenue"></bar-chart>',
        f'<period-filter default="this_month"></period-filter>\n<bar-chart table="{name}" by="country" measure="revenue"></bar-chart>\n<score-card measure="revenue"></score-card>',
    ]:
        result = call("show_dashboard", {"html": html})
        assert result.is_error and "cannot be filtered" in result.content[0].text, result.content[0].text


@pytest.mark.parametrize("html, message", [
    ('<bar-chart table="q_00000000" by="country" measure="profit"></bar-chart>', "not a result of query_data"),
    ('<bar-chart table="q_00000000" by="country" measure="revenue"></bar-chart>', "not a result of query_data"),
    ('<bar-chart table="invoices" by="country" measure="sum(revenue)"></bar-chart>', "Unknown table: invoices"),
    ('<fancy-chart></fancy-chart>', "fancy-chart"),
])
def test_show_dashboard_refuses_a_wrong_dashboard(html, message):
    result = call("show_dashboard", {"html": html})
    assert result.is_error
    assert result.structured_content is None
    assert "was not shown" in result.content[0].text and message in result.content[0].text


def test_show_dashboard_refuses_what_a_result_cannot_give():
    name, _ = query(measures=["revenue"], by=["country"], period=["2026-11-01", "2026-11-30"])
    for html, message in [
        (f'<score-card table="{name}" measure="revenue"></score-card>', "by must name country too"),
        (f'<bar-chart table="{name}" by="category" measure="revenue"></bar-chart>', "has no column category. Its columns: country, revenue"),
        (f'<line-chart table="{name}" by="country" measure="revenue" time="month"></line-chart>', "cannot regroup a result"),
    ]:
        result = call("show_dashboard", {"html": html})
        assert result.is_error and message in result.content[0].text, result.content[0].text


WEB = "select date, country, revenue from orders where channel = 'Web'"   # a view: the orders on the Web
COUNTRIES = ["Belgium", "France", "Germany", "Italy", "Spain"]


def test_run_queries_answers_each_query_and_refuses_a_view_outside_the_allowed_tables():
    view = {"sql": WEB, "date_column": "date"}
    result = call("run_queries", {"queries": {
        "named": {"mode": "semantic", "metrics": ["revenue"], "dimensions": ["country"], "date_range": ["2026-11-01", "2026-11-30"]},
        "view": {"mode": "table", "table": "web", "metrics": ["sum(revenue)"], "dimensions": ["country"], "date_range": ["2026-11-01", "2026-11-30"], "view": view},
        "outside": {"mode": "table", "table": "leak", "metrics": ["count(*)"], "dimensions": [], "view": {"sql": "select * from information_schema.tables"}},
        "function": {"mode": "table", "table": "leak", "metrics": ["count(*)"], "dimensions": [], "view": {"sql": "select * from read_parquet('s3://bucket/x.parquet')"}},
        "unknown": {"mode": "semantic", "metrics": ["profit"], "dimensions": []},
    }})
    assert not result.is_error
    answers = result.structured_content["answers"]
    assert sum(row["revenue"] for row in answers["named"]["rows"]) == pytest.approx(NOVEMBER)
    assert answers["named"]["meta"]["computed_at"]
    assert sorted(row["country"] for row in answers["view"]["rows"]) == COUNTRIES
    assert answers["view"]["meta"]["certified"] is False
    assert "may not read" in answers["outside"]["error"]
    assert "table function" in answers["function"]["error"]
    assert "profit" in answers["unknown"]["error"]
    assert "2 queries answered, 3 refused" in result.content[0].text


def test_run_queries_refuses_too_many_queries():
    result = call("run_queries", {"queries": {str(i): {"mode": "semantic", "metrics": ["revenue"]} for i in range(101)}})
    assert result.is_error


def test_run_queries_answers_as_structured_content_with_a_short_text():
    result = call("run_queries", {"queries": {"a": {"mode": "semantic", "metrics": ["revenue"], "dimensions": ["country"]}}})
    assert not result.is_error
    assert result.structured_content == {"answers": result.structured_content["answers"]}
    assert len(result.structured_content["answers"]["a"]["rows"]) == 5
    assert result.content[0].text == "1 queries answered, 0 refused."


def test_run_queries_refuses_an_answer_too_large_and_a_batch_too_large(monkeypatch):
    by_day = {"mode": "semantic", "metrics": ["revenue"], "dimensions": ["country", "category"], "date_granularity": "day", "limit": 2001}
    result = call("run_queries", {"queries": {"days": by_day}})
    assert "more than 2000 rows" in result.structured_content["answers"]["days"]["error"]
    monkeypatch.setattr(tools, "MAX_BYTES", 600)
    result = call("run_queries", {"queries": {"pairs": {"mode": "semantic", "metrics": ["revenue"], "dimensions": ["country", "category"]}}})
    assert "more than 0 KB" in result.structured_content["answers"]["pairs"]["error"]
    monkeypatch.setattr(tools, "MAX_BYTES", 256 * 1024)
    queries = {name: {"mode": "semantic", "metrics": ["revenue"], "dimensions": ["country", "category"]} for name in ("a", "b")}
    weight = len(json.dumps(call("run_queries", {"queries": {"a": queries["a"]}}).structured_content["answers"]["a"], ensure_ascii=False))
    monkeypatch.setattr(tools, "MAX_BATCH_BYTES", weight + 100)  # room for one answer, not two
    answers = call("run_queries", {"queries": queries}).structured_content["answers"]
    assert "rows" in answers["a"]
    assert f"answers of this batch are more than {(weight + 100) // 1024} KB" in answers["b"]["error"]


def test_the_reference_says_how_to_write_a_live_dashboard_in_a_claude_artifact():
    text = call("bi_components_reference", {}).content[0].text
    assert "## A live dashboard in a Claude artifact" in text
    assert 'default="this_month" for "this month"' in text
    assert "show_dashboard shows frozen figures only" in text


# --- save_artifact, and the page of a saved artifact ---

ARTIFACT = (
    '<script src="https://cdn.jsdelivr.net/npm/bi-components@1.16.0/dist/bi-components.js" defer></script>\n'
    '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bi-components@1.16.0/dist/layout.css">\n'
    '<period-filter default="this_month"></period-filter>\n<value-filter dimension="country"></value-filter>\n'
    '<score-card measure="revenue"></score-card>\n<bar-chart measure="revenue" by="category"></bar-chart>\n'
    '<source-view name="web" date-column="date">select date, country, revenue from orders where channel = \'Web\'</source-view>\n'
    '<data-table table="web" by="country" measure="sum(revenue) as revenue"></data-table>'
)


def save(**arguments):
    return call("save_artifact", {"title": "Countries", "html": ARTIFACT, **arguments})


def test_save_artifact_saves_a_live_dashboard_and_its_versions():
    result = save()
    assert not result.is_error, result.content[0].text
    saved = result.structured_content
    assert re.fullmatch(r"[0-9a-f]{16}", saved["id"])
    assert saved == {"id": saved["id"], "version": 1, "url": f"http://localhost:8080/mcp/artifacts/{saved['id']}"}
    assert saved["url"] in result.content[0].text
    kept = server.artifacts.get(saved["id"])
    assert kept.title == "Countries" and kept.html == ARTIFACT and kept.author is None and kept.created_at
    # The same artifact again: a new version, the latest shown; another call without id: another artifact
    again = save(title="Countries, by channel", artifact=saved["id"]).structured_content
    assert (again["id"], again["version"]) == (saved["id"], 2)
    assert server.artifacts.get(saved["id"]).title == "Countries, by channel"
    assert server.artifacts.get(saved["id"], 1).title == "Countries"
    assert save().structured_content["id"] != saved["id"]
    unknown = save(artifact="0" * 16)
    assert unknown.is_error and "leave artifact out" in unknown.content[0].text
    # Not an id: refused the same way, nothing written outside the folder of the store
    for bad in ("../outside", "UPPER", "a/b"):
        refused = save(artifact=bad)
        assert refused.is_error and "leave artifact out" in refused.content[0].text


@pytest.mark.parametrize("html, message", [
    ('<bar-chart table="q_1a2b3c4d" by="country" measure="revenue"></bar-chart>', "reads no result of query_data"),
    ('<source-view name="november" date-column="date">select date, revenue from orders where date >= \'2026-11-01\'</source-view>\n'
     '<bar-chart table="november" measure="sum(revenue)" by="date"></bar-chart>', "writes the dates 2026-11-01"),
    ('<source-view name="leak">select * from information_schema.tables</source-view>\n<data-table table="leak" by="table_name" measure="count(*)"></data-table>', "information_schema"),
    ('<bar-chart measure="profit" by="country"></bar-chart>', "profit"),
    ('<p>No component</p>', "no component"),
])
def test_save_artifact_refuses_what_a_live_dashboard_may_not_hold(html, message):
    result = call("save_artifact", {"title": "Wrong", "html": html})
    assert result.is_error and "was not saved" in result.content[0].text
    assert message in result.content[0].text, result.content[0].text


def test_save_artifact_keeps_the_scripts_of_the_model():
    # They run in the sandboxed frame of the page, as in a Claude artifact; the rules on the tags stay
    html = ARTIFACT + '\n<p id="note"></p>\n<script>document.getElementById("note").textContent = "Written by a script";</script>'
    result = call("save_artifact", {"title": "Countries", "html": html})
    assert not result.is_error, result.content[0].text
    assert server.artifacts.get(result.structured_content["id"]).html == html


def artifact_data(page: str) -> dict:
    found = re.search(r'<script type="application/json" id="artifact-data">(.*?)</script>', page, re.DOTALL)
    assert found, page
    return json.loads(found.group(1))


def test_the_page_of_a_saved_artifact_is_neither_stored_nor_transformed_by_a_proxy():
    # no-transform: Cloudflare injects no script (its Web Analytics beacon) that the policy of the page would refuse
    from fastapi.testclient import TestClient
    saved = call("save_artifact", {"title": "Countries", "html": ARTIFACT}).structured_content
    response = TestClient(server.app).get(f"/mcp/artifacts/{saved['id']}")
    assert response.status_code == 200
    assert {part.strip() for part in response.headers["cache-control"].split(",")} == {"no-store", "no-transform"}


def test_the_page_of_a_saved_artifact_is_a_host_that_embeds_it_in_a_sandboxed_frame():
    from fastapi.testclient import TestClient
    client = TestClient(server.app)
    html = ARTIFACT + '\n<p id="note"></p>\n<script>if (1 < 2) document.getElementById("note").textContent = "</script><!-- & -->";</script>'
    saved = call("save_artifact", {"title": "Countries </title><b>&</b>", "html": html}).structured_content
    response = client.get(f"/mcp/artifacts/{saved['id']}")
    assert response.status_code == 200 and "text/html" in response.headers["content-type"]
    page = response.text
    # The page of the Host: its title escaped, its script (a file of this server), and the HTML of the model as data:
    # JSON in which nothing can close the element, never markup of the page
    assert "<title>Countries &lt;/title&gt;&lt;b&gt;&amp;&lt;/b&gt;</title>" in page
    assert '<script type="module" src="/mcp/artifact.js"></script>' in page
    data = page.split('id="artifact-data">', 1)[1].split("</script>", 1)[0]
    assert "<" not in data and ">" not in data and "&" not in data
    assert artifact_data(page) == {"title": "Countries </title><b>&</b>", "html": html, "queries": "/mcp/api/queries"}
    # The look of the playground's panel: conversation.css of the library, its header and its body
    assert '<link rel="stylesheet" href="/mcp/static/conversation.css">' in page
    assert "<bi-artifact-panel" in page and "<bi-panel-header>" in page and "<bi-panel-body>" in page
    assert "<bar-chart" not in page and "<source-view" not in page and "<source-api" not in page
    assert "Version 1 of 1" in page
    # Scripts: the files of this server, and inline scripts, which this page has none of: the frame of embedDashboard
    # (srcdoc) inherits this policy, and runs the scripts of the model under its own, with no network
    policy = response.headers["content-security-policy"]
    assert "script-src 'self' 'unsafe-inline';" in policy and "default-src 'none'" in policy and "connect-src 'self'" in policy
    assert "frame-ancestors 'none'" in policy and "unsafe-eval" not in policy
    assert re.findall(r"<script\b[^>]*>", page) == ['<script type="module" src="/mcp/artifact.js">', '<script type="application/json" id="artifact-data">']
    # The script of the Host, and the library it imports
    script = client.get("/mcp/artifact.js")
    assert script.status_code == 200 and "javascript" in script.headers["content-type"]
    assert "from './static/bi-components-host.js'" in script.text and "embedDashboard(" in script.text
    assert "httpResolver(data.queries)" in script.text and "setTimeout" not in script.text   # one request per query
    assert client.get("/mcp/static/bi-components-host.js").status_code == 200
    # Versions
    call("save_artifact", {"title": "Countries, v2", "html": ARTIFACT, "artifact": saved["id"]})
    first = client.get(f"/mcp/artifacts/{saved['id']}?version=1")
    assert first.status_code == 200 and "Version 1 of 2" in first.text and f'href="/mcp/artifacts/{saved["id"]}"' in first.text
    assert artifact_data(first.text)["html"] == html
    assert artifact_data(client.get(f"/mcp/artifacts/{saved['id']}").text)["html"] == ARTIFACT
    assert client.get(f"/mcp/artifacts/{saved['id']}?version=9").status_code == 404
    assert client.get("/mcp/artifacts/nothing").status_code == 404
    # An id is never a path: FileSystemArtifactStore refuses it, the page answers 404
    assert client.get("/mcp/artifacts/..%2F..%2Fetc").status_code == 404
    assert client.get("/mcp/artifacts/A.json").status_code == 404


def test_the_api_of_the_artifacts_is_run_queries():
    from fastapi.testclient import TestClient
    client = TestClient(server.app)
    queries = {
        "named": {"mode": "semantic", "metrics": ["revenue"], "dimensions": ["country"], "date_range": ["2026-11-01", "2026-11-30"]},
        "view": {"mode": "table", "table": "web", "metrics": ["sum(revenue)"], "dimensions": ["country"], "view": {"sql": WEB, "date_column": "date"}},
        "outside": {"mode": "table", "table": "leak", "metrics": ["count(*)"], "dimensions": [], "view": {"sql": "select * from information_schema.tables"}},
    }
    answers = client.post("/mcp/api/queries", json={"queries": queries}).json()["answers"]
    by_tool = call("run_queries", {"queries": queries}).structured_content["answers"]
    assert sum(row["revenue"] for row in answers["named"]["rows"]) == pytest.approx(NOVEMBER)
    rows = lambda answer: sorted(answer["rows"], key=lambda row: json.dumps(row, sort_keys=True))  # noqa: E731 - no order asked
    assert rows(answers["named"]) == rows(by_tool["named"])
    assert rows(answers["view"]) == rows(by_tool["view"])
    assert "may not read" in answers["outside"]["error"]
    # As the Host sends it: the query of the frame on table="web", the definition of the view added by the page
    host = {"mode": "table", "table": "web", "metrics": ["sum(revenue)"], "dimensions": ["country"], "date_range": ["2026-11-01", "2026-11-30"],
            "view": {"sql": WEB, "date_column": "date"}}
    rows_in_november = client.post("/mcp/api/queries", json={"queries": {"0": host}}).json()["answers"]["0"]["rows"]
    total = server.orders.execute("select sum(revenue) from orders where channel = 'Web' and date between '2026-11-01' and '2026-11-30'").fetchone()[0]
    assert sorted(row["country"] for row in rows_in_november) == COUNTRIES
    assert sum(row["sum(revenue)"] for row in rows_in_november) == pytest.approx(total)
    assert client.post("/mcp/api/queries", json={"queries": "no"}).status_code == 400


# --- the data, moved so that they end yesterday ---

def test_the_data_end_yesterday_whatever_the_day():
    file = demo_data.orders_connection()
    for today, shift in [(datetime.date(2026, 12, 1), 0), (datetime.date(2027, 3, 1), 90), (datetime.date(2026, 11, 20), -11)]:
        connection = demo_data.orders_connection(day=today)
        first, last = demo_data.data_dates(connection)
        assert last == today - datetime.timedelta(days=1)
        assert first == datetime.date(2025, 6, 1) + datetime.timedelta(days=shift)
        # The same rows, each a whole number of days later: the same figures by country, by channel, in total
        for sql in ("select count(*), sum(revenue), sum(discount) from orders", "select country, channel, sum(revenue) from orders group by all order by all"):
            assert connection.execute(sql).fetchall() == file.execute(sql).fetchall()
        assert connection.execute("select count(*) from countries").fetchone()[0] == 5
    # Without a day, the dates of the file (Cube's copy has them); the server of these tests did not move them
    assert demo_data.data_dates(file) == (datetime.date(2025, 6, 1), datetime.date(2026, 11, 30))
    assert server.last_day == "2026-11-30"


def test_show_dashboard_refuses_a_result_a_client_would_not_show(monkeypatch):
    name, _ = query(measures=["revenue", "orders"], by=["country", "channel"], time="day", period=["2026-09-01", "2026-11-30"])
    html = f'<data-table table="{name}" by="country, channel, date" measure="revenue, orders"></data-table>'
    shown = call("show_dashboard", {"html": html})
    assert not shown.is_error, shown.content[0].text
    size = len(json.dumps({"content": [{"type": "text", "text": shown.content[0].text}], "structuredContent": shown.structured_content}, ensure_ascii=False))
    assert 30_000 < size <= tools.MAX_SHOWN
    monkeypatch.setattr(tools, "MAX_SHOWN", size - 1)
    refused = call("show_dashboard", {"html": html})
    assert refused.is_error and refused.structured_content is None
    assert f"more than {size - 1:,}" in refused.content[0].text and "Cite fewer results" in refused.content[0].text


def test_a_result_of_query_data_fits_in_a_result_of_show_dashboard():
    # Any one result fits under the cap, with room for its HTML
    assert tools.MAX_STATE_BYTES < tools.MAX_SHOWN
    refused = call("query_data", {"sql": "select * from orders where date >= '2026-03-01'"})
    assert refused.is_error and "more than 100,000 characters" in refused.content[0].text
