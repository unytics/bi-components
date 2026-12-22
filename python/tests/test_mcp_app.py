"""bi_components._mcp_app (the page of the MCP App, the reference of the model) and bi_components._state (the entries
of state show_dashboard writes). The server itself, with FastMCP: docs/examples/server/tests/test_mcp.py."""

from __future__ import annotations

import json
import re
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components._mcp_app import MCP_APP_MIME_TYPE, RESOURCE_URI, _artifact_problems as artifact_problems, _bundle_url as bundle_url, _artifact_script as artifact_script, _data_text, _engine_text, _library_version as library_version, _mcp_app_page as mcp_app_page, _reference_text as reference_text, _resource_domains as resource_domains, _result_problems  # noqa: E402
from bi_components._state import _cited_results, _is_state_result, _state_block, _with_state, _without_state  # noqa: E402

HOST_SCRIPT = "https://example.com/mcp/static/bi-components-host.js"
CAPABILITIES = {
    "modes": ["semantic", "table"],
    "comparisons": [{"name": "yoy", "label": "Same period, a year before"}, {"name": "own"}],
    "dictionary": {"measures": [{"name": "revenue", "label": "Revenue", "format": "eur"}], "dimensions": [{"name": "region", "label": "Region"}]},
    "tables": {},
    "views": {"dialect": "duckdb", "tables": {"sales": ["date", "region", "revenue"]}, "max_views": 8},
}


class PageTest(unittest.TestCase):
    def test_the_page_loads_the_host_script_and_nothing_can_close_its_script(self):
        page = mcp_app_page(HOST_SCRIPT, css="</script><script>alert(1)</script>", lang="fr")
        self.assertTrue(page.startswith("<!doctype html>"))
        self.assertIn('<html lang="fr">', page)
        self.assertIn(f'import {{ showMcpDashboard }} from "{HOST_SCRIPT}";', page)
        self.assertEqual(page.count("</script>"), 1)
        self.assertIn("\\u003c/script>\\u003cscript>alert(1)\\u003c/script>", page)
        self.assertEqual(RESOURCE_URI, "ui://bi-components/dashboard.html")
        self.assertEqual(MCP_APP_MIME_TYPE, "text/html;profile=mcp-app")

    def test_the_version_of_the_files_of_the_server_and_jsdelivr(self):
        page = mcp_app_page(HOST_SCRIPT, version="1.12.0")
        options = json.loads(re.search(r"showMcpDashboard\(document\.getElementById\('dashboard'\), (.*)\);", page).group(1))
        self.assertEqual(options["version"], "1.12.0")
        self.assertNotIn("version", mcp_app_page(HOST_SCRIPT))
        self.assertEqual(resource_domains(HOST_SCRIPT, versions=True), ["https://example.com", "https://cdn.jsdelivr.net"])
        self.assertEqual(resource_domains("https://cdn.jsdelivr.net/npm/bi-components@1.12.0/dist/bi-components-host.js", versions=True), ["https://cdn.jsdelivr.net"])

    def test_a_bundle_of_your_own_in_every_frame(self):
        # create_mcp_server(..., bundle_url=...): the address goes to showMcpDashboard as components, its origin to the
        # resource domains; only an https address of a file named as bi-components bundle names it
        bundle = "https://cdn.jsdelivr.net/npm/@acme/bi@1.0.0/dist/bi-components-acme.js"
        page = mcp_app_page(HOST_SCRIPT, components=bundle)
        options = json.loads(re.search(r"showMcpDashboard\(document\.getElementById\('dashboard'\), (.*)\);", page).group(1))
        self.assertEqual(options["components"], bundle)
        self.assertNotIn('"components"', mcp_app_page(HOST_SCRIPT))
        self.assertEqual(resource_domains(HOST_SCRIPT, [bundle], versions=True), ["https://example.com", "https://cdn.jsdelivr.net"])
        self.assertEqual(resource_domains(HOST_SCRIPT, ["https://bi.example.org/bi-components-acme.js"]), ["https://example.com", "https://bi.example.org"])
        self.assertEqual(bundle_url(bundle), bundle)
        for wrong, message in [
            ("http://bi.example.org/bi-components-acme.js", "https address"),
            ("/bi/bi-components-acme.js", "https address"),
            (None, "https address"),
            ("https://bi.example.org/acme.js", "named bi-components-<name>.js"),
            ("https://bi.example.org/bi-components-host.js", "named bi-components-<name>.js"),
        ]:
            with self.assertRaisesRegex(ValueError, message):
                bundle_url(wrong)
        with self.assertRaisesRegex(ValueError, "https address"):
            mcp_app_page(HOST_SCRIPT, components="http://bi.example.org/bi-components-acme.js")

    def test_the_origins_of_the_page(self):
        self.assertEqual(resource_domains(HOST_SCRIPT), ["https://example.com"])
        self.assertEqual(resource_domains(HOST_SCRIPT, ["https://example.com/a.css", "https://cdn.example.org/b.css"]), ["https://example.com", "https://cdn.example.org"])

    def test_what_the_client_could_not_load_is_refused(self):
        for script, message in [
            ("https://example.com/static/", "needs script"),
            ("/static/bi-components-host.js", "full address"),
            ("file:///dist/bi-components-host.js", "full address"),
            ("ftp://example.com/bi-components-host.js", "http\\(s\\) address"),
        ]:
            with self.assertRaisesRegex(ValueError, message):
                mcp_app_page(script)
        with self.assertRaisesRegex(ValueError, "A resource must be a full address"):
            mcp_app_page(HOST_SCRIPT, resources=["data:text/css,x"])


class ReferenceTest(unittest.TestCase):
    def test_the_reference_has_the_tags_and_the_rules_and_describe_data_the_names(self):
        text = reference_text(CAPABILITIES)
        self.assertIn("# BI Components: tags and attributes", text)
        self.assertIn('table="q_...", with by and measure naming its columns', text)
        # The names of the engine are those of describe_data, never in the reference
        self.assertNotIn("- revenue: Revenue, eur.", text)
        self.assertNotIn("- sales: date, region, revenue", text)
        data = _data_text(CAPABILITIES)
        self.assertIn("- revenue: Revenue, eur.", data)
        self.assertIn("## What query_data(sql=...) and a <source-view> may read (duckdb SQL, one SELECT)", data)
        self.assertIn("- sales: date, region, revenue", data)
        self.assertIn("## What a <source-view> may read", _data_text(CAPABILITIES, query=False))
        self.assertIn("Comparisons, in a live dashboard: ", _data_text(CAPABILITIES, query=False))
        self.assertEqual(_data_text({}), "This engine declares no measure and no dimension.")

    def test_the_rules_name_only_the_tools_of_the_server(self):
        alone = reference_text(CAPABILITIES, tools=["query_data"])
        self.assertIn("call query_data first", alone)
        self.assertNotIn("show_dashboard", alone)
        nothing = reference_text(CAPABILITIES, tools=[], artifact=True)
        self.assertNotIn("query_data", nothing.replace("result of query_data", ""))
        self.assertIn("## A live dashboard\n", nothing)
        self.assertNotIn("run_queries", nothing)

    def test_the_conversation_shows_frozen_figures_only(self):
        text = reference_text(CAPABILITIES)
        self.assertIn("show_dashboard shows frozen figures only", text)
        self.assertIn("never shown by show_dashboard", text)

    def test_a_live_dashboard_in_a_claude_artifact_only_when_asked(self):
        tools = ["query_data", "show_dashboard", "run_queries"]
        self.assertNotIn("Claude artifact", reference_text(CAPABILITIES, tools=tools))
        text = reference_text(CAPABILITIES, tools=tools, artifact=True)
        self.assertIn("## A live dashboard in a Claude artifact", text)
        # The library at the exact version of this package: a saved artifact never changes under its author
        version = library_version()
        self.assertRegex(version, r"^\d+\.\d+\.\d+")
        self.assertEqual(artifact_script(), f"https://cdn.jsdelivr.net/npm/bi-components@{version}/dist/bi-components.js")
        self.assertIn(f'<script src="{artifact_script()}" defer></script>', text)
        self.assertNotIn("bi-components@1/", text)
        self.assertIn('{"mcp": {"servers": [{"server": "NAME", "tools": ["run_queries"]}]}}', text)
        # The period: the relative default of the question, two dates for a fixed period only
        self.assertIn('default="this_month" for "this month"', text)
        self.assertIn("this_year, 30d, 90d, 365d", text)
        # A <source-view> goes with the queries on its name: the server checks it at each run
        self.assertIn("A <source-view> only for what the measures cannot say", text)
        # No source tag: in Claude, bi-components.js finds the connector that has run_queries
        self.assertNotIn("source-claude", text)
        self.assertIn("with no source tag", text)
        self.assertNotIn("save_artifact", text)
        self.assertIn("only when the person asks: save_artifact, with the same HTML", reference_text(CAPABILITIES, tools=tools, artifact=True, save_tool="save_artifact"))
        self.assertIn('<script src="https://example.com/b.js" defer></script>', reference_text(CAPABILITIES, tools=tools, artifact="https://example.com/b.js"))
        # Short: it goes in a prompt
        self.assertLess(len(text) - len(reference_text(CAPABILITIES, tools=tools)), 900)

    def test_a_chat_page_has_the_library_its_dashboards_load_none(self):
        text = reference_text(CAPABILITIES, tools=["query_data", "show_dashboard"], artifact=True, save_tool="save_artifact")
        self.assertIn("no <script> that loads the library", text)
        self.assertNotIn("bi-components.js", text)
        self.assertNotIn("<script src", text)

    def test_what_a_live_dashboard_may_not_hold(self):
        html = """<period-filter default="this_month"></period-filter>
<bar-chart table="q_1a2b3c4d" by="region" measure="revenue"></bar-chart>
<source-view name="south" date-column="date">select date, revenue from sales where region = 'South'</source-view>
<source-view name="november">select * from sales where date between '2026-11-01' and '2026-11-30'</source-view>
<bar-chart measure="revenue" by="region"></bar-chart>"""
        problems = artifact_problems(html)
        self.assertEqual([problem["line"] for problem in problems], [2, 4])
        self.assertIn("reads no result of query_data", problems[0]["message"])
        self.assertIn("writes the dates 2026-11-01, 2026-11-30 in its SQL", problems[1]["message"])
        self.assertEqual(artifact_problems('<period-filter default="90d"></period-filter>\n<bar-chart measure="revenue" by="region"></bar-chart>'), [])

    def test_the_comparisons_of_the_engine(self):
        # In query_data and in a live dashboard: the words of the tags, and the names of the engine as they are, with
        # what it says of them
        self.assertIn('Comparisons, in query_data and a live dashboard: compare="year" (Same period, a year before); compare="own".', _engine_text(CAPABILITIES))
        self.assertIn('compare="yoy_364" (Same weekdays)', _engine_text({**CAPABILITIES, "comparisons": [{"name": "yoy_364", "label": "Same weekdays"}]}))
        described = {"name": "like_for_like", "label": "Like for like", "description": "Stores open both years"}
        self.assertIn('compare="like_for_like" (Like for like): Stores open both years', _engine_text({**CAPABILITIES, "comparisons": [described]}))
        self.assertIn("The engine knows no comparison: no compare.", _engine_text({**CAPABILITIES, "comparisons": []}))


class StateTest(unittest.TestCase):
    def test_the_results_a_dashboard_cites(self):
        html = """<score-card table="q_1a2b3c4d" measure="revenue"></score-card>
<bar-chart table='q_0000ffff' by="region" measure="revenue"></bar-chart>
<bar-chart table=q_1a2b3c4d by="region" measure="revenue"></bar-chart>
<!-- <bar-chart table="q_99999999"></bar-chart> -->
<bar-chart table="sales" by="region" measure="sum(revenue)"></bar-chart>
<bar-chart table="q_1a2b3c4" by="region" measure="revenue"></bar-chart>"""
        self.assertEqual(_cited_results(html), ["q_1a2b3c4d", "q_0000ffff"])
        self.assertTrue(_is_state_result(" q_1a2b3c4d "))
        self.assertFalse(_is_state_result("q_1A2B3C4D"))

    def test_an_entry_cannot_close_its_script(self):
        block = _state_block("q_1a2b3c4d", {"columns": [{"name": "store", "type": "text"}], "rows": [{"store": "</script><script>alert(1)</script>"}], "meta": {}})
        self.assertEqual(block.count("</script>"), 1)
        self.assertTrue(block.startswith('<script type="application/json" data-bi-state="q_1a2b3c4d">'))
        self.assertEqual(json.loads(re.search(r">(.*)</script>", block).group(1))["rows"][0]["store"], "</script><script>alert(1)</script>")
        with self.assertRaises(ValueError):
            _state_block("sales", {})

    def test_only_the_server_writes_the_entries_one_per_result_cited(self):
        forged = '<script type="application/json" data-bi-state="q_1a2b3c4d">{"columns":[],"rows":[{"revenue":1}]}</script>'
        html = f'<score-card table="q_1a2b3c4d" measure="revenue"></score-card>\n{forged}'
        entries = {"q_1a2b3c4d": {"columns": [{"name": "revenue", "type": "number"}], "rows": [{"revenue": 1690700}], "meta": {}}, "q_ffffffff": {"columns": [], "rows": [], "meta": {}}}
        written = _with_state(html, entries)
        self.assertNotIn('{"revenue":1}', written)
        self.assertIn('{"revenue":1690700}', written)
        self.assertEqual(written.count("data-bi-state"), 1)
        self.assertNotIn("q_ffffffff", written)
        self.assertEqual(_without_state(written).strip(), '<score-card table="q_1a2b3c4d" measure="revenue"></score-card>')


class ResultProblemsTest(unittest.TestCase):
    ENTRY = {
        "columns": [{"name": "region", "type": "text"}, {"name": "ca_2025", "type": "number"}, {"name": "ca_2026", "type": "number"}, {"name": "evolution", "type": "number"}],
        "rows": [], "meta": {},
    }

    def problems(self, html: str, entry: dict | None = None) -> list[str]:
        return [problem["message"] for problem in _result_problems(html, {"q_1a286f7a": entry or self.ENTRY})]

    def test_column_as_label_reads_the_column(self):
        html = '<bar-chart table="q_1a286f7a" by="region" measure="ca_2025 as CA 2025, ca_2026 as CA 2026, evolution as Évolution" format="CA 2025:eur, CA 2026:eur, Évolution:pct:line:right" sort-by="ca_2026 desc"></bar-chart>'
        self.assertEqual(self.problems(html), [])
        self.assertEqual(self.problems('<data-table table="q_1a286f7a" by="region as Région" measure=\'evolution as "Évolution (%)"\'></data-table>'), [])

    def test_a_label_never_stands_for_a_missing_column(self):
        [message] = self.problems('<bar-chart table="q_1a286f7a" by="region" measure="margin as Marge, ca_2025"></bar-chart>')
        self.assertIn("q_1a286f7a has no column margin as Marge. Its columns: region, ca_2025, ca_2026, evolution.", message)

    def test_two_columns_of_grain(self):
        entry = {"columns": [{"name": "region", "type": "text"}, {"name": "mois", "type": "date"}, {"name": "ca", "type": "number"}], "rows": [], "meta": {}}
        self.assertEqual(self.problems('<line-chart table="q_1a286f7a" by="mois, region" measure="ca as CA"></line-chart>', entry), [])
        self.assertEqual(self.problems('<line-chart table="q_1a286f7a" by="mois" breakdown-by="region" measure="ca"></line-chart>', entry), [])
        [message] = self.problems('<bar-chart table="q_1a286f7a" by="region" measure="ca"></bar-chart>', entry)
        self.assertIn("by must name mois too", message)


if __name__ == "__main__":
    unittest.main()


class ArtifactHtmlTest(unittest.TestCase):
    def test_the_html_of_an_artifact_passes_the_checks_of_show_dashboard(self):
        from bi_components.validate import _validate_dashboard as validate_dashboard

        html = (
            '<script src="https://cdn.jsdelivr.net/npm/bi-components@1/dist/bi-components.js" defer></script>\n'
            '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bi-components@1/dist/layout.css">\n'
            '<score-card measure="revenue"></score-card>'
        )
        checked = validate_dashboard(html, setup="sandbox")
        self.assertEqual((checked["errors"], checked["warnings"]), ([], []))
        self.assertEqual(_result_problems(html, {}), [])
        other = validate_dashboard('<script src="https://cdn.example/chart.js"></script><score-card measure="revenue"></score-card>', setup="sandbox")
        self.assertEqual([warning["code"] for warning in other["warnings"]], ["external-resource"])
