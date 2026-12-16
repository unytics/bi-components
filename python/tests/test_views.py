"""<source-view> in a sandboxed dashboard: views written by a model, checked and run by the server.

    uv run --isolated --no-project --python 3.13 --with pyyaml --with sqlglot --with duckdb python -m unittest discover python/tests

The cases of tests/fixtures/views.json run here and in tests/views.test.mjs. What needs sqlglot (the check of the
SQL) or DuckDB (the views run) is skipped without them.
"""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components import QueryError, MeasuresEngine, Measures  # noqa: E402
from bi_components.contract import build_capabilities  # noqa: E402
from bi_components import Artifact  # noqa: E402
from bi_components.validate import _validate_dashboard as validate_dashboard  # noqa: E402
from bi_components.prompt import _components_reference as components_reference  # noqa: E402
from bi_components.errors import ViewError  # noqa: E402
from bi_components.views import ViewRegistry, _check_view as check_view, extract_views, _view_problems  # noqa: E402

try:
    import sqlglot
except ImportError:
    sqlglot = None
try:
    import duckdb
except ImportError:
    duckdb = None

ROOT = HERE.parents[1]
FIXTURE = json.loads((ROOT / "tests" / "fixtures" / "views.json").read_text(encoding="utf-8"))
TABLES = FIXTURE["tables"]
ORDERS = ROOT / "docs" / "examples" / "data" / "orders.csv"
SECRET = "a secret of the tests, long enough to sign"


def connection():
    database = duckdb.connect(":memory:")
    database.execute("create table orders as select * from read_csv(?, header = true)", [str(ORDERS)])
    database.execute("""create table countries as select * from (values ('France', 'West'), ('Germany', 'West'), ('Spain', 'South'),
                        ('Italy', 'South'), ('United Kingdom', 'West'), ('Netherlands', 'West')) as t(country, region)""")
    return database


class ExtractTest(unittest.TestCase):

    def test_the_cases_of_the_fixture(self):
        for item in FIXTURE["extract"]:
            with self.subTest(item["name"]):
                html, views = extract_views(item["html"])
                self.assertEqual(views, item["views"])
                self.assertEqual(html, item["html_without"])

    def test_what_can_be_said_without_reading_the_sql(self):
        for item in FIXTURE["problems"]:
            with self.subTest(item["name"]):
                self.assertEqual([problem["code"] for problem in _view_problems(item["views"], tables=TABLES)], item["codes"])


@unittest.skipIf(sqlglot is None, "sqlglot is not installed")
class CheckTest(unittest.TestCase):

    def test_the_cases_of_the_fixture(self):
        for item in FIXTURE["check"]:
            with self.subTest(item["name"]):
                if "code" in item:
                    with self.assertRaises(ViewError) as caught:
                        check_view(item["sql"], tables=TABLES, name="v")
                    self.assertEqual(caught.exception.code, item["code"], str(caught.exception))
                    self.assertIn('<source-view name="v">', str(caught.exception))
                else:
                    checked = check_view(item["sql"], tables=TABLES)
                    self.assertEqual(checked["tables"], item["tables"])
                    self.assertNotIn("--", checked["sql"])  # what runs is written from the tree, without comments

    def test_a_view_is_read_in_the_dialect_of_the_database(self):
        sql = "select country, sum(revenue) as revenue from orders group by 1 qualify row_number() over (order by sum(revenue) desc) <= 3"
        self.assertIn("QUALIFY", check_view(sql, tables=TABLES, dialect="snowflake")["sql"])
        self.assertEqual(check_view("select * from analytics.orders", tables=["analytics.orders"], dialect="bigquery")["tables"], ["analytics.orders"])
        with self.assertRaises(ViewError):
            check_view("select * from orders", tables=["analytics.orders"], dialect="bigquery")

    def test_the_names_of_the_registry(self):
        registry = ViewRegistry(TABLES, secret=SECRET)
        for name, code in (("order", "view-name"), ("countries", "view-name"), ("top stores", "view-name"), ("top_stores", None)):
            with self.subTest(name):
                view = {"name": name, "sql": "select country from orders", "date_column": None}
                if code:
                    with self.assertRaises(ViewError) as caught:
                        registry._check_one(view)
                    self.assertEqual(caught.exception.code, code)
                else:
                    self.assertEqual(registry._check_one(view)["name"], name)
        with self.assertRaises(ViewError) as caught:
            registry._check([{"name": "v", "sql": "select 1 as x"}] * 2)
        self.assertEqual(caught.exception.code, "view-name")
        with self.assertRaises(ViewError) as caught:
            registry._check([{"name": f"v{index}", "sql": "select 1 as x"} for index in range(9)])
        self.assertEqual(caught.exception.code, "view-limit")
        with self.assertRaises(ValueError):
            ViewRegistry(TABLES, secret="short")

    def test_a_token_is_the_server_s_only(self):
        registry = ViewRegistry(TABLES, secret=SECRET)
        token = registry.register([{"name": "v", "sql": "select country, revenue from orders -- all", "date_column": None}])
        self.assertEqual(list(registry._resolve(token)), ["v"])
        self.assertNotIn("--", registry._resolve(token)["v"]["sql"])
        self.assertEqual(registry._resolve(None), {})
        payload, signature = token.split(".")
        forged = json.dumps([{"name": "v", "sql": "select * from secrets", "date_column": None, "columns": None}]).encode()
        import base64
        for wrong in (f"{payload}.{signature[:-2]}AA", f"{base64.urlsafe_b64encode(forged).decode().rstrip('=')}.{signature}", "x", 42, "a.b.c"):
            with self.subTest(wrong=wrong), self.assertRaises(ViewError) as caught:
                registry._resolve(wrong)
            self.assertEqual(caught.exception.code, "view-token")
        # Signed with the key of the server (a leaked key): the views are checked again, so no more than a model may write
        import hashlib
        import hmac
        for sql in ("select * from secrets", "delete from orders", "select * from read_csv('/etc/passwd')"):
            payload = base64.urlsafe_b64encode(json.dumps([{"name": "v", "sql": sql, "date_column": None, "columns": None}]).encode()).decode().rstrip("=")
            signed = f"{payload}.{base64.urlsafe_b64encode(hmac.new(registry._key, payload.encode(), hashlib.sha256).digest()).decode().rstrip('=')}"
            with self.subTest(sql=sql), self.assertRaises(ViewError) as caught:
                registry._resolve(signed)
            self.assertNotEqual(caught.exception.code, "view-token")
        # Another secret, another allow-list or another dialect: not the same server
        for other in (ViewRegistry(TABLES, secret=SECRET + "!"), ViewRegistry({"orders": TABLES["orders"]}, secret=SECRET), ViewRegistry(TABLES, secret=SECRET, dialect="postgres")):
            with self.assertRaises(ViewError):
                other._resolve(token)

    def test_the_capabilities_of_an_engine_with_views(self):
        registry = ViewRegistry(TABLES, secret=SECRET)
        found = build_capabilities(modes=["semantic", "table"], views=registry.capabilities())
        self.assertEqual(found["views"]["dialect"], "duckdb")
        with self.assertRaisesRegex(TypeError, "views needs \"table\" in modes"):
            build_capabilities(modes=["semantic"], views=registry.capabilities())
        with self.assertRaisesRegex(TypeError, "views is"):
            build_capabilities(modes=["table"], views={"dialect": "duckdb"})


@unittest.skipIf(sqlglot is None or duckdb is None, "sqlglot and duckdb are needed")
class EngineTest(unittest.TestCase):

    def setUp(self):
        self.database = connection()
        self.registry = ViewRegistry.for_duckdb(self.database, TABLES, secret=SECRET)
        self.model = Measures.load({**json.loads((ROOT / "docs" / "examples" / "data" / "measures.json").read_text(encoding="utf-8")), "table": "orders"})
        self.engine = self.registry.engine(MeasuresEngine(self.model, self.database), self.database)
        self.token = self.registry.register([
            {"name": "by_region", "sql": "select o.date, o.country, c.region, o.revenue from orders o join countries c using (country)", "date_column": "date"},
            {"name": "top_categories", "sql": "select country, category, sum(revenue) as revenue from orders group by 1, 2 qualify row_number() over (partition by country order by sum(revenue) desc) <= 2", "date_column": None},
        ])

    def query(self, spec, rights=None, token=None):
        return self.engine.query({"contract": 2, "mode": "table", **spec}, rights=rights or {}, options={"views": self.token if token is None else token})

    def test_a_view_is_a_table_for_the_components(self):
        answer = self.query({"table": "by_region", "measures": ["sum(revenue)"], "dimensions": ["region"], "sort_by": "sum(revenue)"}, rights=None)
        self.assertEqual(answer["meta"], {"certified": False, "view": "by_region"})
        self.assertEqual(answer["columns"], [{"name": "region"}, {"name": "sum(revenue)"}])
        expected = dict(self.database.execute("select c.region, sum(o.revenue) from orders o join countries c using (country) group by 1").fetchall())
        self.assertEqual({row["region"]: round(row["sum(revenue)"], 2) for row in answer["rows"]}, {key: round(value, 2) for key, value in expected.items()})
        # The period and the time series apply to the date column of the view; a breakdown, a click filter too
        monthly = self.query({"table": "by_region", "measures": ["sum(revenue)"], "date_granularity": "month", "date_range": ["2026-01-01", "2026-03-31"], "filters": {"region": ["West"]}}, rights=None)
        self.assertEqual([row["date"][:10] for row in monthly["rows"]], ["2026-01-01", "2026-02-01", "2026-03-01"])
        self.assertEqual(monthly["columns"], [{"name": "date"}, {"name": "sum(revenue)"}])
        stacked = self.query({"table": "by_region", "measures": ["sum(revenue)"], "dimensions": ["country"], "breakdown": "region"}, rights=None)
        self.assertTrue(stacked["rows"])
        self.assertEqual(stacked["columns"], [{"name": "country"}, {"name": "region"}, {"name": "sum(revenue)"}])
        histogram = self.query({"table": "by_region", "measures": ["count(*) as Orders"], "dimensions": ["revenue"], "bins": {"revenue": 100}}, rights=None)
        self.assertEqual(histogram["columns"], [{"name": "revenue", "bin_width": 100}, {"name": "count(*) as Orders", "label": "Orders"}])
        self.assertTrue(all(row["revenue"] % 100 == 0 for row in histogram["rows"]))
        self.assertEqual(len(self.query({"table": "top_categories", "measures": ["sum(revenue)"], "dimensions": ["country", "category"]}, rights=None)["rows"]), 2 * self.database.execute("select count(distinct country) from orders").fetchone()[0])

    def test_the_rights_of_the_viewer_apply_to_each_table_the_view_reads(self):
        france = self.query({"table": "by_region", "measures": ["sum(revenue)"], "dimensions": ["country"]}, rights={"country": ["France"]})
        self.assertEqual([row["country"] for row in france["rows"]], ["France"])
        for nobody in ({"country": []}, {"country": None}):  # an empty scope is "nothing", refused as the engines refuse it
            with self.subTest(rights=nobody), self.assertRaisesRegex(QueryError, "Access denied"):
                self.query({"table": "by_region", "measures": ["sum(revenue)"], "dimensions": ["country"]}, rights=nobody)
        # Fail closed: rights that name no column of the tables a view may read refuse, never read every row
        with self.assertRaisesRegex(QueryError, "^Access denied: the rights of the viewer name contry"):
            self.query({"table": "by_region", "measures": ["sum(revenue)"]}, rights={"contry": ["France"]})
        # {} restricts nothing, as None
        self.assertEqual(self.query({"table": "by_region", "measures": ["sum(revenue)"]}, rights={})["rows"],
                         self.query({"table": "by_region", "measures": ["sum(revenue)"]}, rights=None)["rows"])
        # A view that only reads a table of the rights is filtered too, before its window functions
        top = self.query({"table": "top_categories", "measures": ["sum(revenue)"], "dimensions": ["country"]}, rights={"country": ["Spain"]})
        self.assertEqual([row["country"] for row in top["rows"]], ["Spain"])

    def test_what_the_frame_may_not_do(self):
        refused = (
            ({"table": "orders", "measures": ["sum(revenue)"]}, "Unknown table: orders"),               # a table: only views
            ({"table": "by_region", "measures": ["sum(secret)"]}, "Unknown column"),                   # the columns of the view
            ({"table": "by_region", "measures": ["sum(revenue)"], "where": "1=1"}, "where"),           # still refused
            ({"table": "by_region", "measures": ["(select 1)"]}, "orbidden"),
        )
        for spec, message in refused:
            with self.subTest(spec=spec), self.assertRaisesRegex(QueryError, message):
                self.query(spec, rights=None)
        with self.assertRaises(ViewError):
            self.query({"table": "by_region", "measures": ["sum(revenue)"]}, rights=None, token="forged.token")
        with self.assertRaisesRegex(QueryError, "Unknown table"):
            self.query({"table": "by_region", "measures": ["sum(revenue)"]}, rights=None, token="")

    def test_a_query_may_carry_its_view_as_source_api_and_an_artifact_send_it(self):
        # <source-api> and a Claude artifact send the <source-view> of their page with each query on its name: checked
        # here (check_view, then the database) at each run, with the rights of the viewer
        view = {"sql": "select o.date, o.country, c.region, o.revenue from orders o join countries c using (country)", "date_column": "date"}
        spec = {"contract": 2, "mode": "table", "table": "by_region", "measures": ["sum(revenue)"], "dimensions": ["country"], "view": view}
        answer = self.engine.query(spec, rights={"country": ["France"]})
        self.assertEqual(answer["meta"], {"certified": False, "view": "by_region"})
        self.assertEqual([row["country"] for row in answer["rows"]], ["France"])
        self.assertEqual(self.engine.answer({"queries": {"q1": spec}}, rights={})["answers"]["q1"]["meta"]["view"], "by_region")
        refused = (
            ({"sql": "select * from information_schema.tables"}, "may not read"),
            ({"sql": "select * from read_parquet('s3://bucket/x.parquet')"}, "table function"),
            ({"sql": "delete from orders"}, "not one SELECT"),
            ({"sql": "select country from orders", "date_column": "day"}, "not a column of the view"),
            ("select 1", "the <source-view> of the table"),
        )
        for bad, message in refused:
            with self.subTest(view=bad), self.assertRaisesRegex(QueryError, message):
                self.engine.query({**spec, "view": bad}, rights={})
        answers = self.engine.answer({"queries": {"q1": {**spec, "view": {"sql": "drop table orders"}}}}, rights={})["answers"]
        self.assertIn("not one SELECT", answers["q1"]["error"])

    def test_other_queries_go_to_the_engine(self):
        answer = self.engine.query({"contract": 2, "mode": "semantic", "measures": ["revenue"]}, rights={}, options={"views": self.token})
        self.assertNotIn("certified", answer["meta"])
        found = self.engine.query({"contract": 2, "mode": "capabilities"}, rights=None)["capabilities"]
        self.assertIn("table", found["modes"])
        self.assertEqual(found["tables"], {})
        self.assertEqual(found["views"]["tables"], TABLES)

    def test_the_validator_checks_the_views_as_the_server_runs_them(self):
        found = self.engine.capabilities()
        html = (
            '<source-view name="u" date-column="day">select date, revenue from orders</source-view>\n'
            '<source-view name="w">select region, nope from countries</source-view>\n'
            '<source-view name="x">select * from customers</source-view>\n'
            '<bar-chart table="v" measure="sum(margin)" by="date"></bar-chart>\n'
            '<source-view name="v" date-column="date">select date, revenue from orders</source-view>'
        )
        codes = [(error["code"], error["line"]) for error in validate_dashboard(html, setup="sandbox", capabilities=found, views=self.registry)["errors"]]
        self.assertIn(("view-date-column", 1), codes)
        self.assertIn(("view-database", 2), codes)
        self.assertIn(("view-table", 3), codes)
        self.assertIn(("invalid-table-query", 4), codes)  # margin is not a column of v
        # Without the registry, sqlglot still reads the SQL of each view
        codes = [error["code"] for error in validate_dashboard(html, setup="sandbox", capabilities=found)["errors"]]
        self.assertEqual(codes, ["view-table"])

    def test_a_model_is_told_the_views_and_its_view_is_checked(self):
        # What the reference tells a model (the tool bi_components_reference of an MCP server), and what the validator
        # tells it of a view it wrote: the same rules as the server runs
        capabilities = {**self.engine.capabilities(), "views": self.registry.capabilities()}
        reference = components_reference(capabilities=capabilities, setup="sandbox")
        self.assertIn("<source-view>: A view", reference)
        self.assertIn("It reads orders, countries.", reference)
        wrong = '<source-view name="v">select country from customers</source-view>\n<bar-chart table="v" measure="count(*)" by="country"></bar-chart>'
        right = wrong.replace("customers", "orders")
        checked = validate_dashboard(wrong, setup="sandbox", capabilities=capabilities, views=self.registry)
        self.assertIn("view-table", [error["code"] for error in checked["errors"]])
        self.assertTrue(validate_dashboard(right, setup="sandbox", capabilities=capabilities, views=self.registry)["ok"])
        # The public way: the engine checks its views and its queries (Artifact.validate), and tells its tags
        self.assertTrue(Artifact(html=right).validate(self.engine, setup="sandbox")["ok"])
        self.assertIn("view-table", [error["code"] for error in Artifact(html=wrong).validate(self.engine, setup="sandbox")["errors"]])
        self.assertIn("<source-view>: A view", self.engine.reference(setup="sandbox"))

    def test_a_select_checked_as_a_view(self):
        self.assertEqual(self.registry.dialect, "duckdb")
        self.assertEqual(self.registry.describe("select country from orders"), ["country"])
        checked = self.registry.check_sql("select country, sum(revenue) as revenue from orders group by 1")
        self.assertEqual(checked, check_view("select country, sum(revenue) as revenue from orders group by 1", tables=TABLES))
        with self.assertRaises(ViewError):
            self.registry.check_sql("select * from customers")
        with self.assertRaises(ViewError):
            self.registry.check_sql("select * from read_csv('x.csv')")


if __name__ == "__main__":
    unittest.main()
