"""migrate_measures.py: one stored artifact of before 1.18.0 (`metrics`) rewritten with `measures`. On made-up
files and on the fixtures of the repository: no real data."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

SERVER = Path(__file__).resolve().parents[1]
ROOT = SERVER.parents[2]
sys.path.insert(0, str(SERVER))

from bi_components import Artifact, MeasuresEngine  # noqa: E402
from bi_components.errors import RenderError  # noqa: E402
from bi_components.outputs._key import query_key  # noqa: E402
from bi_components.spec import sanitize_spec  # noqa: E402

import migrate_measures as migrate  # noqa: E402

OLD_HTML = """<h1>Key metrics of the shop</h1>
<p>Our metrics: revenue and orders.</p>
<metrics-explorer measure="revenue, orders" by="country"></metrics-explorer>
<div id="chart"></div>
<script>
  const { rows } = await dashboard.query({ metrics: ['revenue'], dimensions: ['country'], sort_by: 'revenue' });
  const other = await dashboard.query({ mode: 'semantic', dimensions: ['channel'], metrics: ['orders'] });
  const json = JSON.parse('{"metrics": ["revenue"]}');
  document.querySelector('metrics-explorer').setAttribute('by', 'channel');
</script>"""

NEW_HTML = """<h1>Key metrics of the shop</h1>
<p>Our metrics: revenue and orders.</p>
<measures-explorer measure="revenue, orders" by="country"></measures-explorer>
<div id="chart"></div>
<script>
  const { rows } = await dashboard.query({ measures: ['revenue'], dimensions: ['country'], sort_by: 'revenue' });
  const other = await dashboard.query({ mode: 'semantic', dimensions: ['channel'], measures: ['orders'] });
  const json = JSON.parse('{"measures": ["revenue"]}');
  document.querySelector('measures-explorer').setAttribute('by', 'channel');
</script>"""


def conversation(key: str) -> dict:
    """A conversation as the stores keep it: a tool call whose arguments are JSON text, its result, a visual."""
    spec = {"mode": "semantic", key: ["revenue"], "dimensions": ["country"]}
    return {
        "id": "c1",
        "messages": [
            {"role": "assistant", "parts": [
                {"type": "tool_call", "name": "run_queries", "arguments": json.dumps({"queries": {"q": spec}})},
                {"type": "tool_call", "name": "query_data", "arguments": {"queries": {"q": spec}}},
                {"type": "tool_result", "output": json.dumps({"answers": {"q": {"rows": [], "spec": spec}}})},
                {"type": "dashboard", "html": OLD_HTML if key == "metrics" else NEW_HTML},
            ]},
        ],
        "metadata": {
            "dictionary": {key: ["revenue", "orders"], "dimensions": ["country"], "attributes": [], "synonyms": {}},
            "host": {"valuesMetric" if key == "metrics" else "valuesMeasure": "orders"},
            # The variables of a query of the dbt Semantic Layer: its own key, kept
            "dbt": {"metrics": [{"name": "revenue"}], "groupBy": [{"name": "metric_time", "grain": "MONTH"}]},
            "note": "The metrics of the quarter",
        },
    }


class TextTest(unittest.TestCase):
    def test_the_html_of_an_artifact(self):
        self.assertEqual(migrate.migrate_text(OLD_HTML), NEW_HTML)

    def test_twice_changes_nothing(self):
        self.assertEqual(migrate.migrate_text(NEW_HTML), NEW_HTML)

    def test_the_options_of_a_host(self):
        self.assertEqual(migrate.migrate_text("embedDashboard(frame, { valuesMetric: 'orders' })"), "embedDashboard(frame, { valuesMeasure: 'orders' })")
        self.assertEqual(migrate.migrate_text("sanitize_spec(raw, values_metric='orders')"), "sanitize_spec(raw, values_measure='orders')")


class JsonTest(unittest.TestCase):
    def test_a_conversation(self):
        self.assertEqual(migrate.migrate_json(conversation("metrics")), {**conversation("measures"), "metadata": {
            **conversation("measures")["metadata"],
            "dbt": conversation("metrics")["metadata"]["dbt"],
        }})

    def test_the_queries_it_writes_are_read_by_the_package(self):
        migrated = migrate.migrate_json(conversation("metrics"))
        spec = migrated["messages"][0]["parts"][1]["arguments"]["queries"]["q"]
        self.assertEqual(sanitize_spec(spec)["measures"], ["revenue"])

    def test_objects_of_other_apis_are_kept(self):
        for value in (
            {"metrics": [{"name": "revenue"}]},  # the metrics of dbt, not names
            {"metrics": ["revenue"], "groupBy": []},  # a key no query has
            {"metrics": 12, "mode": "semantic"},
            {"metrics": ["a"], "measures": ["b"]},  # already both: nothing to choose
        ):
            self.assertEqual(migrate.migrate_json(value), value)

    def test_a_datastore_entity(self):
        entity = {"title": "Sales", "body": json.dumps(conversation("metrics")), "metadata": "{}", "html": OLD_HTML}
        migrated = migrate.migrate_json(entity)
        self.assertEqual(migrated["html"], NEW_HTML)
        body = json.loads(migrated["body"])
        self.assertEqual(body["metadata"]["dictionary"]["measures"], ["revenue", "orders"])
        self.assertEqual(migrated["metadata"], "{}")

    def test_a_file_keeps_its_indentation(self):
        for indent in (None, 2, 4):
            text = json.dumps(conversation("metrics"), indent=indent) + "\n"
            out = migrate.migrate_document(text)
            self.assertEqual(out, json.dumps(json.loads(out), indent=indent, ensure_ascii=False) + "\n")
            self.assertEqual(migrate.migrate_document(out), out)


class AnswersTest(unittest.TestCase):
    """An answers file of a render, keyed by the hashes of the queries: the plan of its dashboard says which key
    becomes which."""

    HTML = (ROOT / "tests" / "fixtures" / "outputs" / "weekly.html").read_text(encoding="utf-8")
    NOW = json.loads((ROOT / "tests" / "fixtures" / "outputs" / "weekly.answers.json").read_text(encoding="utf-8"))

    @classmethod
    def setUpClass(cls):
        # The plan runs the renderer of the package: a package built without it (the pure wheel without Node)
        # cannot plan, and so cannot re-key
        try:
            Artifact(html=cls.HTML).plan(today=cls.NOW["as_of"])
        except RenderError as error:
            raise unittest.SkipTest(f"no renderer: {error}") from None

    def before(self) -> dict:
        """The same file as 1.17.0 wrote it: the keys of the queries with `metrics`."""
        plan = Artifact(html=self.HTML).plan(today=self.NOW["as_of"])
        old = {query.key: query_key({("metrics" if key == "measures" else key): value for key, value in query.spec.items()}) for query in plan.queries}
        return {**self.NOW, "answers": {old[key]: answer for key, answer in self.NOW["answers"].items()}}

    def test_the_keys_of_the_plan(self):
        before = self.before()
        self.assertNotEqual(set(before["answers"]), set(self.NOW["answers"]))
        rekeyed, unknown = migrate.rekey_answers(before, self.HTML)
        self.assertEqual(rekeyed, self.NOW)
        self.assertEqual(unknown, [])

    def test_a_key_no_query_has_is_kept_and_reported(self):
        before = self.before()
        before["answers"]["0123456789abcdef"] = {"rows": []}
        rekeyed, unknown = migrate.rekey_answers(before, self.HTML)
        self.assertEqual(unknown, ["0123456789abcdef"])
        self.assertIn("0123456789abcdef", rekeyed["answers"])

    def test_the_command_line(self):
        with tempfile.TemporaryDirectory() as folder:
            answers = Path(folder) / "answers.json"
            answers.write_text(json.dumps(self.before(), indent=4) + "\n", encoding="utf-8")
            html = Path(folder) / "dashboard.html"
            html.write_text(self.HTML, encoding="utf-8")
            out = Path(folder) / "new.json"
            self.assertEqual(migrate.main([str(answers), "--html", str(html), "-o", str(out)]), 0)
            self.assertEqual(json.loads(out.read_text(encoding="utf-8")), self.NOW)
            with self.assertRaises(SystemExit):
                migrate.main([str(answers)])  # an answers file needs its dashboard
            with self.assertRaises(SystemExit):
                migrate.main([str(answers), "--html", str(html), "-o", str(answers)])  # never in place
            page = Path(folder) / "page.html"
            page.write_text(OLD_HTML, encoding="utf-8")
            self.assertEqual(migrate.main([str(page), "-o", str(out)]), 0)
            self.assertEqual(out.read_text(encoding="utf-8"), NEW_HTML)


class RecordedTest(unittest.TestCase):
    """The recorded conversations and artifacts of data/ are already of 1.18.0: nothing to rewrite."""

    def test_nothing_to_migrate(self):
        for path in sorted((SERVER / "data").rglob("*.json")):
            text = path.read_text(encoding="utf-8")
            self.assertEqual(migrate.migrate_document(text), text, path.name)

    def test_the_engine_answers_a_migrated_query(self):
        from demo_data import orders_connection

        engine = MeasuresEngine(SERVER / "engines" / "measures.yaml", orders_connection())
        spec = migrate.migrate_json({"mode": "semantic", "metrics": ["orders"], "dimensions": ["channel"]})
        self.assertTrue(engine.query(spec, rights=None)["rows"])


if __name__ == "__main__":
    unittest.main()
