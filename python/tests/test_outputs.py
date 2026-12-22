"""The outputs in Python (`bi_components.outputs`): the key of a query (the cases of tests/fixtures/frozen_keys.json,
which src/outputs/key.js writes), and plan, answers and render through the renderer of the package (in the
repository: bin/bi-components.mjs with node; in a wheel: its own executable). The checks of the validator are cases
of tests/fixtures/validate_dashboard.json (test_validate.py).

    python -m unittest python/tests/test_outputs.py
"""

import base64
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile
from email import message_from_bytes, policy
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components import Artifact, MeasuresEngine, columns_for, outputs  # noqa: E402
from datetime import date  # noqa: E402

from bi_components.errors import QueryError, RenderError  # noqa: E402
from bi_components.outputs._api import _render as render, _renderer_command as renderer_command  # noqa: E402
from bi_components.spec import restrict_filters  # noqa: E402
from bi_components.outputs._key import canonical_json, query_key  # noqa: E402


def plan(html, only=None, **options):
    return Artifact(html=html).plan(outputs=only, **options)

ROOT = HERE.parents[1]
FIXTURES = ROOT / "tests" / "fixtures"
WEEKLY = (FIXTURES / "outputs" / "weekly.html").read_text(encoding="utf-8")
ANSWERS = json.loads((FIXTURES / "outputs" / "weekly.answers.json").read_text(encoding="utf-8"))
NOW = "2026-12-01T07:00:00Z"


def has_renderer() -> bool:
    try:
        renderer_command()
        return True
    except RenderError:
        return False


needs_renderer = unittest.skipUnless(has_renderer() or os.environ.get("CI"), "no renderer: node and the repository, or a wheel that carries one")


class KeyTest(unittest.TestCase):

    def test_the_keys_of_javascript(self):
        cases = json.loads((FIXTURES / "frozen_keys.json").read_text(encoding="utf-8"))["cases"]
        self.assertGreaterEqual(len(cases), 8)
        for case in cases:
            with self.subTest(case=case["canonical"]):
                self.assertEqual(canonical_json(case["spec"]), case["canonical"])
                self.assertEqual(query_key(case["spec"]), case["key"])

    def test_filter_values_in_any_order(self):
        self.assertEqual(query_key({"measures": ["a"], "filters": {"c": ["x", "y"]}}), query_key({"filters": {"c": ["y", "x"]}, "measures": ["a"]}))
        self.assertNotEqual(query_key({"measures": ["a", "b"]}), query_key({"measures": ["b", "a"]}))
        self.assertEqual(canonical_json({"a": 1.0, "b": 0.1, "c": 1e21, "d": 1e-7}), '{"a":1,"b":0.1,"c":1e+21,"d":1e-7}')


class RendererTest(unittest.TestCase):

    def test_the_renderer_given_wins(self):
        with mock.patch.dict(os.environ, {"BIC_RENDER_BIN": "/opt/bic-render"}):
            self.assertEqual(renderer_command(), ["/opt/bic-render"])

    def test_a_bundle_needs_node(self):
        with mock.patch.dict(os.environ, {"BIC_RENDER_BIN": "/opt/bic-render.cjs"}), mock.patch.object(outputs._api, "_node", return_value=None):
            with self.assertRaisesRegex(RenderError, "needs node"):
                renderer_command()

    def test_without_any_renderer_the_error_says_what_to_do(self):
        with mock.patch.object(outputs._api, "PACKAGE", Path(tempfile.mkdtemp())), mock.patch.object(outputs._api, "REPOSITORY", Path(tempfile.mkdtemp())):
            with mock.patch.dict(os.environ, {"BIC_RENDER_BIN": ""}):
                with self.assertRaisesRegex(RenderError, "Install a wheel"):
                    renderer_command()


@needs_renderer
class RenderTest(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.result = render(WEEKLY, ANSWERS, now=NOW)

    def test_the_plan(self):
        the_plan = plan(WEEKLY, today="2026-12-01")
        self.assertEqual(the_plan.as_of, "2026-12-01")
        self.assertEqual(the_plan.state, {"filters": {"channel": "Web"}, "dateRange": ["2026-11-23", "2026-11-29"], "options": {}})
        self.assertEqual(sorted(query.key for query in the_plan.queries), sorted(ANSWERS["answers"]))
        for query in the_plan.queries:
            self.assertEqual(query.key, query_key(query.spec))
        only = plan(WEEKLY, "slack", today="2026-12-01")
        self.assertEqual([one["kind"] for one in only.outputs], ["slack"])
        with self.assertRaisesRegex(ValueError, "today is a day"):
            plan(WEEKLY, today="1 December")
        with self.assertRaisesRegex(ValueError, "no output"):
            plan(WEEKLY, ["sms"])

    def test_every_output(self):
        result = self.result
        self.assertTrue(result.ok)
        self.assertEqual([one.name for one in result.files], [
            "weekly-sales.xlsx", "countries.png", "countries.alt.txt", "email.eml", "email.html", "email/chart-1.png", "email/chart-2.png",
            "teams.json", "teams.message.json", "slack.json", "google_chat.json", "report.json",
        ])
        self.assertEqual(json.loads(result.file("report.json").data), result.report)
        self.assertEqual(result.teams.payload["attachments"][0]["content"], result.teams.card)
        self.assertEqual(result.teams.card["version"], "1.5")
        self.assertIn("blocks", result.slack.payload)
        self.assertIn("cardsV2", result.google_chat.payload)
        self.assertEqual(json.loads(result.file("slack.json").data), result.slack.payload)
        self.assertTrue(result.file("countries.png").data.startswith(b"\x89PNG\r\n\x1a\n"))
        self.assertEqual(result.outputs["chart"].images[0].filename, "countries.png")

    def test_the_email_as_mime_and_for_graph(self):
        email = self.result.email
        self.assertEqual(email.subject, "Weekly sales")
        self.assertEqual([image.content_id for image in email.images], ["chart-1@bi-components", "chart-2@bi-components"])
        self.assertEqual([one.filename for one in email.attachments], ["weekly-sales.xlsx", "countries.png"])
        message = email.to_mime(sender="reports@example.com", to=["team@example.com", "boss@example.com"])
        self.assertEqual(message["To"], "team@example.com, boss@example.com")
        types = [part.get_content_type() for part in message.walk()]
        self.assertEqual(types[:6], ["multipart/mixed", "multipart/alternative", "text/plain", "multipart/related", "text/html", "image/png"])
        parsed = message_from_bytes(email.to_eml(sender="reports@example.com", to="team@example.com"), policy=policy.default)
        self.assertEqual(parsed["From"], "reports@example.com")
        inline = [part for part in parsed.walk() if part["Content-ID"]]
        self.assertEqual([part["Content-ID"] for part in inline], ["<chart-1@bi-components>", "<chart-2@bi-components>"])
        self.assertIn('src="cid:chart-1@bi-components"', parsed.get_body(("html",)).get_content())
        graph = email.to_graph_message(to="team@example.com")
        attachments = graph["message"]["attachments"]
        self.assertEqual([one.get("contentId") for one in attachments], ["chart-1@bi-components", "chart-2@bi-components", None, None])
        self.assertEqual(base64.b64decode(attachments[2]["contentBytes"]), email.attachments[0].data)
        self.assertTrue(graph["saveToSentItems"])

    def test_the_renderer_receives_no_variable_of_the_server(self):
        ran = []

        def run(command, **options):
            ran.append(options["env"])
            return real(command, **options)

        real = subprocess.run
        with mock.patch.dict(os.environ, {"SECRET_KEY": "s3cret", "NODE_OPTIONS": "--no-such-option"}), mock.patch("subprocess.run", run):
            self.assertTrue(render(WEEKLY, ANSWERS, "teams", now=NOW).ok)
        self.assertIn("PATH", ran[0])
        self.assertLessEqual(set(ran[0]), {"PATH", "LD_LIBRARY_PATH", "SYSTEMROOT", "TEMP", "TMP", "TMPDIR", "TZ"})

    def test_a_list_of_entities_in_the_email_and_in_teams(self):
        html = """<source-measures src="x.json"></source-measures><output-email id="mail" to="a@b.c"></output-email><output-teams id="card"></output-teams>
<data-table by="country, city" limit="2"></data-table>"""
        try:
            import duckdb
        except ImportError:
            self.skipTest("duckdb is not installed")
        connection = duckdb.connect()
        connection.execute("create table places as select * from (values ('France', 'Lille'), ('Spain', 'Bilbao')) as t(country, city)")
        engine = MeasuresEngine({"contract": 2, "table": "places", "measures": [{"name": "n", "sql": "count(*)"}], "dimensions": [{"name": "country"}, {"name": "city"}]}, connection)
        result = Artifact(html=html).render(engine, rights=None)
        self.assertTrue(result.ok, result.report)
        self.assertRegex(result.email.html, r"Lille(.|\n)*Bilbao")
        self.assertRegex(json.dumps(result.teams.card), r"Lille.*Bilbao")

    def test_the_excel_file_opens(self):
        data = self.result.outputs["data"].data
        names = zipfile.ZipFile(io.BytesIO(data)).namelist()
        self.assertIn("xl/workbook.xml", names)
        try:
            import openpyxl
        except ImportError:
            self.skipTest("openpyxl is not installed")
        book = openpyxl.load_workbook(io.BytesIO(data))
        self.assertEqual(book.sheetnames, ["Countries", "Daily", "Detail Table", "About"])

    def test_write(self):
        with tempfile.TemporaryDirectory() as folder:
            written = self.result.write(folder)
            self.assertTrue((Path(folder) / "email" / "chart-1.png").is_file())
            self.assertEqual(len(written), len(self.result.files))

    def test_a_query_that_fails(self):
        the_plan = plan(WEEKLY, "teams", today=date(2026, 12, 1))

        def run(spec):
            if spec["dimensions"] == ["country"]:
                raise PermissionError("Access denied on store")
            key = query_key(spec)
            return {**ANSWERS["answers"][key], "meta": {**ANSWERS["answers"][key].get("meta", {}), "sql": "select 1"}}

        with self.assertLogs("bi_components", "ERROR") as logged:
            answers = the_plan.answers_from(run, frozen_by="service:weekly", computed_at=NOW)
        # What an output shows is generic: the text of the exception goes to the log, for the host only
        self.assertEqual(list(answers["errors"].values()), [{"message": "Query failed"}])
        self.assertNotIn("Access denied on store", json.dumps(answers))
        self.assertIn("Access denied on store", "\n".join(logged.output))
        self.assertTrue(all("sql" not in answer.get("meta", {}) for answer in answers["answers"].values()))
        self.assertEqual(answers["frozen_by"], "service:weekly")
        refused = render(WEEKLY, answers, "teams", now=NOW)
        self.assertFalse(refused.ok)
        self.assertIn("Query failed", json.dumps(refused.messages))
        self.assertNotIn("Access denied on store", json.dumps(refused.messages))
        allowed = render(WEEKLY, answers, "teams", allow_errors=True, now=NOW)
        self.assertTrue(allowed.ok)
        self.assertIn("Not available", json.dumps(allowed.teams.card))

    def test_answers_from_your_own_runs(self):
        the_plan = plan(WEEKLY, "teams", today="2026-12-01")
        keys = [query.key for query in the_plan.queries]
        columns = columns_for(the_plan.queries[0].spec)
        file = the_plan.answers_from_results({keys[0]: {"columns": columns, "rows": [], "meta": {"sql": "select 1"}}}, errors={keys[1]: "Timeout"}, computed_at=NOW)
        self.assertEqual(file["answers"][keys[0]], {"columns": columns, "rows": [], "meta": {}})
        self.assertEqual(file["errors"], {keys[1]: {"message": "Timeout"}})
        # The rows alone get the columns of their query; an answer that does not describe its rows is refused
        self.assertEqual(the_plan.answers_from_results({keys[0]: []})["answers"][keys[0]], {"columns": columns, "rows": []})
        with self.assertRaisesRegex(ValueError, "^The answer has no columns: contract 2"):
            the_plan.answers_from_results({keys[0]: {"rows": [], "meta": {}}})
        # The file says its contract, once: it is saved, and read again by the renderer of any version
        self.assertEqual(file["contract"], 2)
        self.assertNotIn("version", file)
        self.assertNotIn("version", the_plan.raw)
        self.assertTrue(all(query.spec["contract"] == 2 for query in the_plan.queries))
        with self.assertRaisesRegex(ValueError, "answers file: contract is 2 \\(this version of BI Components\\), not 1"):
            render(WEEKLY, {**file, "contract": 1}, "teams", allow_errors=True, now=NOW)
        with self.assertRaisesRegex(ValueError, "Not a key of the plan"):
            the_plan.answers_from_results({"0000000000000000": {"rows": []}})

    @needs_renderer
    def test_rows_alone_of_a_comparison_with_the_previous_value_only(self):
        # No variation column for rows that hold none: the score card computes it from the previous value
        the_plan = plan(WEEKLY, "teams", today="2026-12-01")
        orders = next(query.key for query in the_plan.queries if query.spec["measures"] == ["orders"])
        results = {query.key: ANSWERS["answers"][query.key] for query in the_plan.queries}
        results[orders] = [{"orders": 17, "orders_prev": 14}]
        file = the_plan.answers_from_results(results, computed_at=NOW)
        self.assertEqual(file["answers"][orders]["columns"], [{"name": "orders"}, {"name": "orders_prev", "role": "previous", "of": "orders"}])
        result = render(WEEKLY, file, "teams", now=NOW)
        self.assertTrue(result.ok)
        self.assertIn("+21.4%", json.dumps(result.teams.card, ensure_ascii=False))

    def test_with_an_engine(self):
        try:
            import duckdb
        except ImportError:
            self.skipTest("DuckDB is not installed")

        data = ROOT / "docs" / "examples" / "data"
        connection = duckdb.connect()
        connection.execute(f"create table orders as select * from read_csv_auto('{data / 'orders.csv'}')")
        measures = json.loads((data / "measures.json").read_text(encoding="utf-8"))
        engine = MeasuresEngine({**measures, "table": "orders"}, connection)
        result = Artifact(html=WEEKLY).render(engine, outputs=["teams", "data"], rights=None, today="2026-12-01", computed_at=ANSWERS["computed_at"], now=NOW)
        self.assertTrue(result.ok, result.messages)
        self.assertEqual(result.teams.card, json.loads(render(WEEKLY, ANSWERS, "teams", now=NOW).file("teams.json").data))
        # The rights of whoever the output is for: a filter they may not see is refused, as on a page
        denied = Artifact(html=WEEKLY).render(engine, outputs="teams", rights={"channel": ["Store"]}, today="2026-12-01", now=NOW)
        self.assertFalse(denied.ok)
        # The output says "Query failed"; the host reads why in query_errors
        self.assertIn("Query failed", json.dumps(denied.messages))
        self.assertNotIn("Access denied", json.dumps(denied.messages))
        self.assertTrue(denied.query_errors)
        self.assertTrue(all("Access denied" in str(error) for error in denied.query_errors.values()))
        with self.assertRaisesRegex(TypeError, "rights"):
            Artifact(html=WEEKLY).render(engine, outputs="teams", today="2026-12-01")

    SCRIPT_ROWS = [{"country": "France", "revenue": 30, "orders": 4, "margin": 0.2}, {"country": "Italy", "revenue": 50, "orders": 2, "margin": 0.1}]

    def script_answer(self, spec):
        names = [*(spec.get("dimensions") or []), *spec["measures"]]
        return {"contract": 2, "columns": [{"name": name} for name in names], "rows": [{name: row[name] for name in names} for row in self.SCRIPT_ROWS], "meta": {}}

    def test_a_dashboard_script(self):
        """Its queries first, then those of the page it leaves; its error is the one of the render."""
        html = (FIXTURES / "dashboard_script" / "sales.html").read_text(encoding="utf-8")
        first = plan(html, "email", today="2026-12-01")
        self.assertEqual((first.complete, [query.components for query in first.queries]), (False, [["dashboard script"]]))
        file = first.answers_from(self.script_answer)
        with self.assertRaisesRegex(RenderError, "asks a query that has no answer .*plan again with these answers"):
            first.render({**file, "answers": {}})
        second = first.next(file)
        self.assertEqual((second.complete, [query.spec["measures"] for query in second.queries]), (True, [["revenue"], ["orders"], ["margin"]]))
        file = second.answers_from(self.script_answer)
        self.assertEqual(len(file["answers"]), 4)
        result = second.render(file, now=NOW)
        self.assertIn("Italy leads", result.email.html)
        self.assertEqual(len(result.email.images), 3)
        with self.assertRaisesRegex(RenderError, "dashboard script did not end within 1000 ms"):
            plan(html.replace("const { rows }", "while (true) {} const { rows }"), today="2026-12-01")

    def test_a_link_of_a_dashboard_script_needs_link_hosts(self):
        html = """<h1>Sales</h1><p id="more">More</p><output-email></output-email><script type="dashboard">
          document.getElementById('more').innerHTML = '<a href="https://example.com/?r=50">More</a>';</script>"""
        refused = Artifact(html=html).render(mock.Mock(), rights=None, today="2026-12-01", now=NOW)
        self.assertEqual((refused.ok, refused.email), (False, None))
        self.assertIn("a link to example.com, which an output refuses", json.dumps(refused.report))
        self.assertIn('href="https://example.com/?r=50"', Artifact(html=html).render(mock.Mock(), rights=None, today="2026-12-01", now=NOW, link_hosts=["example.com"]).email.html)

    def test_the_queries_of_a_dashboard_script_have_the_rights_of_the_reader(self):
        asked = []

        class OneEngine:
            def query(_, spec, *, rights, options=None):
                asked.append((spec["measures"], rights))
                if "margin" in spec["measures"]:
                    raise QueryError("Access denied: margin")
                return self.script_answer({**spec, "filters": restrict_filters(spec.get("filters"), rights)})

        html = """<h1 id="head">Sales</h1><output-email></output-email><score-card measure="orders"></score-card><script type="dashboard">
          const { rows } = await dashboard.query({ measures: ['revenue'], dimensions: ['country'] });
          let margin = 'none';
          %s
          document.getElementById('head').textContent = rows[0].country + ' ' + margin;</script>"""
        margin = "margin = (await dashboard.query({ measures: ['margin'] })).rows[0].margin;"
        rights = {"country": ["France"]}
        result = Artifact(html=html % ("try { " + margin + " } catch (error) { margin = error.message; }")).render(OneEngine(), rights=rights, today="2026-12-01", now=NOW)
        self.assertEqual((result.ok, result.email.subject), (True, "France Query failed"))
        self.assertEqual([str(error) for error in result.query_errors.values()], ["Access denied: margin"])
        self.assertEqual(asked, [(["revenue"], rights), (["margin"], rights), (["orders"], rights)])
        with self.assertRaisesRegex(RenderError, "The dashboard script failed.*Query failed") as caught:
            Artifact(html=html % margin).render(OneEngine(), rights=rights, today="2026-12-01", now=NOW)
        self.assertNotIn("denied", str(caught.exception))
        self.assertEqual(str(caught.exception.__cause__), "Access denied: margin")

    def test_commentary_with_an_engine(self):
        # A <bi-markdown> and its <bi-value>s through the same API: one query per distinct value, the text in each
        # message with its values formatted
        try:
            import duckdb
        except ImportError:
            self.skipTest("DuckDB is not installed")

        data = ROOT / "docs" / "examples" / "data"
        connection = duckdb.connect()
        connection.execute(f"create table orders as select * from read_csv_auto('{data / 'orders.csv'}')")
        measures = json.loads((data / "measures.json").read_text(encoding="utf-8"))
        engine = MeasuresEngine({**measures, "table": "orders"}, connection)
        page = (
            '<h1>Sales</h1>\n<score-card measure="revenue"></score-card>\n'
            '<bi-markdown>\n## What happened\n\nRevenue reached **<bi-value measure="revenue"></bi-value>** '
            'from <bi-value measure="orders"></bi-value> orders.\n\n- Web <bi-value measure="revenue"></bi-value>\n</bi-markdown>\n'
            '<output-slack></output-slack><output-email></output-email>'
        )
        self.assertEqual(len(plan(page, today="2026-12-01").queries), 2)
        result = Artifact(html=page).render(engine, rights=None, today="2026-12-01", computed_at=NOW, now=NOW)
        self.assertTrue(result.ok, result.messages)
        texts = [block["text"]["text"] for block in result.slack.payload["blocks"] if block.get("text", {}).get("type") == "mrkdwn"]
        self.assertIn("*What happened*", texts)
        self.assertTrue(any(text.startswith("Revenue reached *") and text.endswith(" orders.") for text in texts), texts)
        self.assertIn("<h2", result.email.html)
        self.assertNotIn("bi-value", result.email.html)

    def test_the_command(self):
        with tempfile.TemporaryDirectory() as folder:
            answers = Path(folder) / "answers.json"
            answers.write_text(json.dumps(ANSWERS), encoding="utf-8")
            page = Path(folder) / "weekly.html"
            page.write_text(WEEKLY, encoding="utf-8")
            command = [sys.executable, "-m", "bi_components", "render"]
            env = {**os.environ, "PYTHONPATH": str(HERE.parent / "src")}
            done = subprocess.run([*command, str(page), "--answers", str(answers), "--output", "google_chat", "--out", folder], env=env, capture_output=True, check=False)
            self.assertEqual(done.returncode, 0, done.stderr)
            self.assertIn("cardsV2", (Path(folder) / "google_chat.json").read_text(encoding="utf-8"))
            wrong = subprocess.run([*command, "plan", str(page), "--nope"], env=env, capture_output=True, check=False)
            self.assertEqual(wrong.returncode, 2)


@unittest.skipUnless(shutil.which("node"), "needs node")
class SameAsNodeTest(unittest.TestCase):
    """The files of a render in Python are those of `bi-components render` in Node, byte for byte."""

    def test_same_files(self):
        cli = ROOT / "bin" / "bi-components.mjs"
        if not cli.is_file():
            self.skipTest("needs the repository")
        request = json.dumps({"command": "render", "html": WEEKLY, "answers": ANSWERS, "options": {"now": NOW}})
        node = json.loads(subprocess.run(["node", str(cli), "render", "--stdin"], input=request.encode(), capture_output=True, check=True).stdout)
        python = render(WEEKLY, ANSWERS, now=NOW)
        self.assertEqual([one["name"] for one in node["files"]], [one.name for one in python.files])
        for one, mine in zip(node["files"], python.files):
            self.assertEqual(base64.b64decode(one["data"]), mine.data, one["name"])


if __name__ == "__main__":
    unittest.main()
