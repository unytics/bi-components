"""The MCP server of the example, through the in-memory client of FastMCP: the tools and their _meta.ui, the resource
and its policy, query_data, show_dashboard with the entries of state, run_queries.

    pytest docs/examples/mcp-app          # from the root of the repository, with requirements.txt installed
"""

from __future__ import annotations

import asyncio
import json
import re
import sys
from pathlib import Path

import pytest
from fastmcp import Client

sys.path.insert(0, str(Path(__file__).resolve().parent))
import server  # noqa: E402

URI = "ui://bi-components/dashboard.html"


def run(steps):
    """Runs `steps(client)` with a client of the server, in memory."""
    async def main():
        async with Client(server.mcp) as client:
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
    assert sorted(tools) == ["bi_components_reference", "query_data", "run_queries", "show_dashboard"]
    assert all(tool["annotations"]["readOnlyHint"] for tool in tools.values())
    assert tools["show_dashboard"]["_meta"]["ui"] == {"resourceUri": URI, "visibility": ["model", "app"]}
    # run_queries is for the dashboards: the MCP App, and a Claude artifact, which only sees what the model sees
    assert tools["run_queries"]["_meta"]["ui"] == {"resourceUri": URI, "visibility": ["model", "app"]}
    assert "not by the model" in tools["run_queries"]["description"] and "query_data" in tools["run_queries"]["description"]
    assert "ui" not in tools["query_data"].get("_meta", {})


def test_the_resource_and_its_policy():
    listed = run(lambda client: client.list_resources())
    assert [resource.model_dump(by_alias=True, exclude_none=True)["_meta"]["ui"] for resource in listed] == [{"csp": {"resourceDomains": ["http://localhost:8080"]}, "prefersBorder": False}]
    content = run(lambda client: client.read_resource(URI))[0]
    assert content.mime_type == "text/html;profile=mcp-app"
    assert content.meta["ui"]["csp"] == {"resourceDomains": ["http://localhost:8080"]}
    # The interface loads the library from the server itself, under the MCP endpoint
    assert 'import { showMcpDashboard } from "http://localhost:8080/mcp/static/bi-components-host.js";' in content.text
    # Each dashboard gets Inter, served here too (the origin of resourceDomains covers it), and keeps the look of the
    # library: not the colours and the font of the client
    options = json.loads(re.search(r"showMcpDashboard\(document\.getElementById\('dashboard'\), (.*)\);", content.text).group(1))
    assert options["resources"] == ["http://localhost:8080/mcp/static/fonts/inter.css", "http://localhost:8080/mcp/static/fonts/inter-latin-wght-normal.woff2"]
    assert options["hostStyles"] is False


def test_the_files_the_interface_loads_are_served_with_cors():
    from fastapi.testclient import TestClient
    client = TestClient(server.app)
    for path, kind in [("bi-components-host.js", "javascript"), ("layout.css", "text/css"), ("fonts/inter.css", "text/css"), ("fonts/inter-latin-wght-normal.woff2", "font/woff2")]:
        response = client.get(f"/mcp/static/{path}")
        assert response.status_code == 200, path
        assert kind in response.headers["content-type"], path
        assert response.headers["access-control-allow-origin"] == "*"
    stylesheet = client.get("/mcp/static/fonts/inter.css").text
    assert 'src: url("inter-latin-wght-normal.woff2") format("woff2")' in stylesheet
    assert '--bic-font: "Inter"' in stylesheet


def test_the_reference():
    text = call("bi_components_reference", {}).content[0].text
    assert "# BI Components: tags and attributes" in text
    assert 'table="q_...", with by and measure naming its columns' in text
    assert "- basket: Average basket, eur." in text
    assert "Today is 2026-12-09" in text


def test_query_data_gives_an_extract_and_a_name_and_keeps_the_whole_result():
    name, extract = query(measures=["revenue", "tickets"], by=["store"], period=["2026-11-01", "2026-11-30"], sort="revenue desc")
    assert re.fullmatch(r"q_[0-9a-f]{8}", name)
    assert extract["row_count"] == 12
    assert extract["rows"][0] == {"store": "Paris Centre", "revenue": 264900, "tickets": 3610}
    # The totals of the selection, as the engine computes them: November 2026
    assert extract["totals"]["revenue"] == 1690700 and extract["totals"]["tickets"] == 24940
    assert [column["name"] for column in extract["columns"]] == ["store", "revenue", "tickets"]
    # The same question, the same name
    assert query(measures=["revenue", "tickets"], period=["2026-11-01", "2026-11-30"], sort="revenue desc", by=["store"])[0] == name
    # At most 20 rows for the model; the server keeps them all
    daily, extract = query(measures=["revenue"], time="day", period=["2026-11-01", "2026-11-30"])
    assert extract["row_count"] == 30 and len(extract["rows"]) == 20
    assert len(server.results[daily]["rows"]) == 30


def test_query_data_with_sql_checked_by_check_view():
    name, extract = query(sql="select region, sum(revenue) / sum(tickets) as basket from sales where date between '2026-11-01' and '2026-11-30' group by region order by region")
    assert [row["region"] for row in extract["rows"]] == ["North", "Paris area", "South", "West"]
    assert extract["columns"][0] == {"name": "region", "type": "text"}
    refused = call("query_data", {"sql": "select * from read_csv('/etc/passwd')"})
    assert refused.is_error and "table function" in refused.content[0].text
    assert call("query_data", {"measures": ["profit"]}).is_error


def test_query_data_refuses_a_result_too_big():
    refused = call("query_data", {"sql": "select * from sales"})
    assert refused.is_error and "more than 2000 rows" in refused.content[0].text


def test_show_dashboard_writes_the_entries_of_the_results_it_cites_only():
    regions, _ = query(measures=["revenue"], by=["region"], period=["2026-11-01", "2026-11-30"])
    stores, _ = query(measures=["basket"], by=["store"], period=["2026-11-01", "2026-11-30"])
    other, _ = query(measures=["tickets"], period=["2026-11-01", "2026-11-30"])
    forged = '<script type="application/json" data-bi-state="%s">{"columns":[],"rows":[{"revenue":1}]}</script>' % regions
    html = f'<bar-chart table="{regions}" by="region" measure="revenue"></bar-chart>\n<data-table table="{stores}" by="store" measure="basket"></data-table>\n{forged}'
    result = call("show_dashboard", {"html": html, "title": "November"})
    assert not result.is_error, result.content[0].text
    shown = result.structured_content["html"]
    entries = state_entries(shown)
    assert sorted(entries) == sorted([regions, stores])
    assert other not in shown
    assert sum(row["revenue"] for row in entries[regions]["rows"]) == 1690700
    assert entries[regions]["meta"]["computed_at"]
    assert '{"revenue":1}' not in shown
    # The model reads a summary, not the data
    text = result.content[0].text
    assert "2 components" in text and regions in text and "removed" in text
    assert "1690700" not in text


# The year before and the year after, by region: a result whose columns the model names with labels of its own
COMPARISON = """select region,
  sum(revenue) filter (where date between '2025-09-01' and '2025-11-30') as ca_2025,
  sum(revenue) filter (where date between '2026-09-01' and '2026-11-30') as ca_2026,
  ca_2026 / ca_2025 - 1 as evolution
from sales group by region"""


def test_column_as_label_on_a_result_as_a_model_writes_it():
    name, extract = query(sql=COMPARISON)
    assert [column["name"] for column in extract["columns"]] == ["region", "ca_2025", "ca_2026", "evolution"]
    html = (
        f'<bar-chart table="{name}" by="region" measure="ca_2025 as CA 2025, ca_2026 as CA 2026, evolution as Évolution" '
        'format="CA 2025:eur, CA 2026:eur, Évolution:pct:line:right" sort-by="ca_2026 desc" height="320px"></bar-chart>\n'
        f'<data-table table="{name}" by="region" measure="ca_2025 as CA 2025, ca_2026 as CA 2026, evolution as Évolution" '
        'format="CA 2025:eur:bar, CA 2026:eur:bar, Évolution:pct" sort-by="ca_2026 desc"></data-table>'
    )
    result = call("show_dashboard", {"html": html})
    assert not result.is_error, result.content[0].text
    entry = state_entries(result.structured_content["html"])[name]
    assert [row["region"] for row in entry["rows"]] == [row["region"] for row in extract["rows"]]
    # A label never stands for a column the result does not have
    refused = call("show_dashboard", {"html": f'<bar-chart table="{name}" by="region" measure="margin as Marge"></bar-chart>'})
    assert refused.is_error and "has no column margin as Marge. Its columns: region, ca_2025, ca_2026, evolution" in refused.content[0].text


def test_a_result_of_two_columns_of_grain_is_drawn_by_both():
    name, _ = query(measures=["revenue"], by=["region"], time="month", period=["2026-09-01", "2026-11-30"])
    assert not call("show_dashboard", {"html": f'<data-table table="{name}" by="region, date" measure="revenue as CA"></data-table>'}).is_error
    refused = call("show_dashboard", {"html": f'<bar-chart table="{name}" by="region" measure="revenue"></bar-chart>'})
    assert refused.is_error and "by must name date too" in refused.content[0].text


def test_a_result_no_longer_in_memory_is_computed_again_from_its_query():
    name, _ = query(measures=["revenue"], by=["region"], period=["2026-10-01", "2026-10-31"])
    first = server.results.pop(name)
    result = call("show_dashboard", {"html": f'<bar-chart table="{name}" by="region" measure="revenue"></bar-chart>'})
    assert not result.is_error
    assert state_entries(result.structured_content["html"])[name]["rows"] == first["rows"]


def test_a_live_dashboard_has_no_state():
    result = call("show_dashboard", {"html": '<period-filter></period-filter>\n<bar-chart measure="revenue" by="region" compare="year"></bar-chart>'})
    assert not result.is_error, result.content[0].text
    assert "data-bi-state" not in result.structured_content["html"]
    assert "live dashboard" in result.content[0].text


@pytest.mark.parametrize("html, message", [
    ('<bar-chart measure="profit" by="region"></bar-chart>', "profit"),
    ('<bar-chart table="q_00000000" by="region" measure="revenue"></bar-chart>', "not a result of query_data"),
    ('<bar-chart table="sales" by="region" measure="sum(revenue)"></bar-chart>', "Unknown table: sales"),
    ('<fancy-chart></fancy-chart>', "fancy-chart"),
])
def test_show_dashboard_refuses_a_wrong_dashboard(html, message):
    result = call("show_dashboard", {"html": html})
    assert result.is_error
    assert result.structured_content is None
    assert "was not shown" in result.content[0].text and message in result.content[0].text


def test_show_dashboard_refuses_what_a_result_cannot_give():
    name, _ = query(measures=["revenue"], by=["region"], period=["2026-11-01", "2026-11-30"])
    for html, message in [
        (f'<score-card table="{name}" measure="revenue"></score-card>', "by must name region too"),
        (f'<bar-chart table="{name}" by="store" measure="revenue"></bar-chart>', "has no column store. Its columns: region, revenue"),
        (f'<line-chart table="{name}" by="region" measure="revenue" time="month"></line-chart>', "cannot regroup a result"),
    ]:
        result = call("show_dashboard", {"html": html})
        assert result.is_error and message in result.content[0].text, result.content[0].text


def test_run_queries_answers_each_query_and_refuses_a_view_outside_the_allowed_tables():
    view = {"sql": "select date, store, revenue from sales where region = 'South'", "date_column": "date"}
    result = call("run_queries", {"queries": {
        "named": {"mode": "semantic", "metrics": ["revenue"], "dimensions": ["region"], "date_range": ["2026-11-01", "2026-11-30"]},
        "view": {"mode": "table", "table": "south", "metrics": ["sum(revenue)"], "dimensions": ["store"], "date_range": ["2026-11-01", "2026-11-30"], "view": view},
        "outside": {"mode": "table", "table": "leak", "metrics": ["count(*)"], "dimensions": [], "view": {"sql": "select * from information_schema.tables"}},
        "function": {"mode": "table", "table": "leak", "metrics": ["count(*)"], "dimensions": [], "view": {"sql": "select * from read_parquet('s3://bucket/x.parquet')"}},
        "unknown": {"mode": "semantic", "metrics": ["profit"], "dimensions": []},
    }})
    assert not result.is_error
    answers = result.structured_content["answers"]
    assert sum(row["revenue"] for row in answers["named"]["rows"]) == 1690700
    assert answers["named"]["meta"]["computed_at"]
    assert sorted(row["store"] for row in answers["view"]["rows"]) == ["Marseille", "Nice", "Toulon"]
    assert answers["view"]["meta"]["certified"] is False
    assert "may not read" in answers["outside"]["error"]
    assert "table function" in answers["function"]["error"]
    assert "profit" in answers["unknown"]["error"]
    assert "2 queries answered, 3 refused" in result.content[0].text


def test_run_queries_refuses_too_many_queries():
    result = call("run_queries", {"queries": {str(i): {"mode": "semantic", "metrics": ["revenue"]} for i in range(101)}})
    assert result.is_error


def test_run_queries_answers_as_structured_content_with_a_short_text():
    result = call("run_queries", {"queries": {"a": {"mode": "semantic", "metrics": ["revenue"], "dimensions": ["store"]}}})
    assert not result.is_error
    assert result.structured_content == {"answers": result.structured_content["answers"]}
    assert len(result.structured_content["answers"]["a"]["rows"]) == 12
    assert result.content[0].text == "1 queries answered, 0 refused."


def test_run_queries_refuses_an_answer_too_large_and_a_batch_too_large(monkeypatch):
    by_day = {"mode": "semantic", "metrics": ["revenue"], "dimensions": ["store"], "date_granularity": "day", "limit": 2001}
    result = call("run_queries", {"queries": {"days": by_day}})
    assert "more than 2000 rows" in result.structured_content["answers"]["days"]["error"]
    monkeypatch.setattr(server, "MAX_BYTES", 600)
    result = call("run_queries", {"queries": {"stores": {"mode": "semantic", "metrics": ["revenue"], "dimensions": ["store"]}}})
    assert "more than 0 KB" in result.structured_content["answers"]["stores"]["error"]
    monkeypatch.setattr(server, "MAX_BYTES", 256 * 1024)
    queries = {name: {"mode": "semantic", "metrics": ["revenue"], "dimensions": ["store"]} for name in ("a", "b")}
    weight = len(json.dumps(call("run_queries", {"queries": {"a": queries["a"]}}).structured_content["answers"]["a"], ensure_ascii=False))
    monkeypatch.setattr(server, "MAX_BATCH_BYTES", weight + 100)  # room for one answer, not two
    answers = call("run_queries", {"queries": queries}).structured_content["answers"]
    assert "rows" in answers["a"]
    assert f"answers of this batch are more than {(weight + 100) // 1024} KB" in answers["b"]["error"]


def test_the_reference_says_how_to_write_a_dashboard_in_a_claude_artifact():
    text = call("bi_components_reference", {}).content[0].text
    assert "## A dashboard in a Claude artifact" in text
    assert "with no source tag" in text and "<source-claude-mcp" not in text
    assert '{"mcp": {"servers": [{"server": "NAME", "tools": ["run_queries"]}]}}' in text


def test_the_html_of_an_artifact_is_shown_as_it_is():
    # The same HTML as in a Claude artifact: its script line (and a layout.css) are accepted, the frame removes them
    html = (
        '<script src="https://cdn.jsdelivr.net/npm/bi-components@1/dist/bi-components.js" defer></script>\n'
        '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bi-components@1/dist/layout.css">\n'
        '<period-filter default="90d"></period-filter>\n<bar-chart measure="revenue" by="region"></bar-chart>'
    )
    result = call("show_dashboard", {"html": html})
    assert not result.is_error, result.content[0].text
    # Any other script is still refused
    refused = call("show_dashboard", {"html": '<script src="https://cdn.example/chart.js"></script>\n<bar-chart measure="revenue" by="region"></bar-chart>'})
    assert refused.is_error and "cannot load an address" in refused.content[0].text
