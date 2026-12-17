"""`Measures.load`: the checks of a file, the command, and the DuckDB engine. The cases shared with the
JavaScript (tests/fixtures/measures.json) run in test_fixtures.py.

    python3 -m unittest discover python/tests

The engine runs on a small table built here; the playground runs it on the orders of the documentation
(docs/examples/server/tests/test_playground.py).
"""

from __future__ import annotations

import builtins
import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components import QueryError, MeasuresEngine, Measures  # noqa: E402
from bi_components.errors import MeasuresError  # noqa: E402
from bi_components.__main__ import main  # noqa: E402
from bi_components.answer import check_answer  # noqa: E402
from bi_components import Engine  # noqa: E402

schema = Engine.schema

try:
    import duckdb
except ImportError:  # the engine needs DuckDB, the rest of the package does not
    duckdb = None
try:  # `--with jsonschema`: every answer of the engine is checked against the contract
    import jsonschema
except ImportError:
    jsonschema = None

PLAYGROUND = HERE.parents[1] / "docs" / "examples" / "server" / "engines" / "measures.yaml"

MODEL = {
    "contract": 2,
    "table": "orders",
    "time_column": "date",
    "dimensions": [
        {"name": "country", "label": "Country", "synonyms": ["market"]},
        {"name": "channel"},
        {"name": "store", "sql": "upper(store)"},
        {"name": "city", "attribute_of": "store", "label": "City"},
        {"name": "year", "sql": "year(date)"},
    ],
    "measures": [
        {"name": "revenue", "sql": "sum(revenue)", "label": "Revenue", "format": "eur", "synonyms": ["turnover"]},
        {"name": "web_revenue", "sql": "sum(revenue)", "filter": "channel = 'Web'", "format": "eur"},
        {"name": "orders", "sql": "count(*)", "format": "int"},
        {"name": "avg_order_value", "sql": "{revenue} / nullif({orders}, 0)", "format": "eur"},
        {"name": "web_share", "sql": "{web_revenue} / {revenue}", "format": "pct"},
    ],
    "params": {
        "exclude_discounts": {"type": "boolean", "where": "discount = 0"},
        "min_amount": {"type": "number", "where": "revenue >= {value}"},
        "scope": {"type": ["web", "all"], "where": "{value} = 'all' or channel = 'Web'"},
    },
}
ROWS = [
    # date, country, channel, store, city, revenue, discount
    ("2025-01-10", "France", "Web", "p01", "Paris", 100.0, 0),
    ("2025-02-10", "France", "Store", "p01", "Paris", 300.0, 10),
    ("2026-01-05", "France", "Web", "p02", "Lyon", 50.0, 0),
    ("2026-01-20", "Spain", "Store", "m01", "Madrid", 200.0, 0),
    ("2026-02-03", "Spain", "Web", "m01", "Madrid", 400.0, 20),
    ("2026-02-15", "Italy", "Web", "r01", "Rome", 10.0, 0),
]


def semantic(**fields) -> dict:
    return {"contract": 2, "mode": "semantic", "measures": ["revenue"], **fields}


class LoaderTest(unittest.TestCase):

    def refused(self, data) -> list[str]:
        with self.assertRaises(MeasuresError) as refused:
            Measures.load(data)
        return refused.exception.errors

    def test_every_error_at_once(self):
        errors = self.refused({
            "contract": 1, "table": "orders", "sql": "select 1", "joins": [],
            "dimensions": [
                {"name": "country", "colour": "red"},
                {"name": "1st"},
                {"name": "city", "attribute_of": "store"},
                {"name": "revenue"},
            ],
            "measures": [
                {"name": "revenue", "sql": "sum(revenue)", "format": "euro"},
                {"name": "ratio", "sql": "{revenue} / {margin}", "filter": "channel = 'Web'"},
                {"name": "a", "sql": "{b} + 1"},
                {"name": "b", "sql": "{a} + 1"},
                {"name": "web", "sql": "sum(revenue) / count(*)", "filter": "channel = 'Web'"},
                {"name": "nothing"},
            ],
            "params": {"country": {"type": "boolean"}, "flag": {"type": "bool", "where": "x"}, "on": {"type": "boolean", "where": "x = {value}"}},
        })
        self.assertEqual(errors, [
            "file: unknown key joins. The keys are: contract, table, sql, time_column, dimensions, measures, params",
            "file: contract is 2 (this version of BI Components), not 1",
            "file: give table (a name) or sql (a select), one of the two",
            "dimension country: unknown key colour. The keys are: name, sql, label, description, synonyms, attribute_of",
            'dimension 2: name "1st" is not a name (letters, digits and _, not starting with a digit)',
            "dimension city: attribute_of names no dimension (store)",
            "measure revenue: the name is already used by a dimension",
            "measure nothing: sql is required: an aggregate, such as sum(revenue), or references to other measures, such as {revenue} / {orders}",
            "measure ratio: {revenue} is no measure of the file",
            "measure ratio: {margin} is no measure of the file",
            "measure ratio: a derived measure has no filter. Put the filter on the measures it uses",
            "measure web: with a filter, sql is one aggregate, such as sum(revenue)",
            "measure a: a cycle, a -> b -> a",
            "param country: the name is already used by a dimension",
            "param flag: type is boolean, string, number, or a list of values",
            "param on: a boolean param has no {value}: its where applies when it is true",
        ])

    def test_shapes(self):
        self.assertEqual(self.refused([]), ["the file is an object with contract, table or sql, dimensions, measures and params"])
        # The contract: a file of an earlier version says version, one of no contract or another is refused
        old = {"table": "t", "measures": [{"name": "n", "sql": "count(*)"}]}
        self.assertEqual(self.refused({**old, "version": 1}), ['file: version is now contract: write "contract": 2'])
        self.assertEqual(self.refused(old), ["file: contract is 2 (this version of BI Components), not none"])
        self.assertEqual(self.refused({**old, "contract": "2"}), ['file: contract is 2 (this version of BI Components), not "2"'])
        self.assertEqual(self.refused({**old, "contract": True}), ["file: contract is 2 (this version of BI Components), not true"])
        self.assertEqual(self.refused({**old, "contract": 2.0}), ["file: contract is 2 (this version of BI Components), not 2.0"])
        self.assertIn("file: measures is a list of one measure or more", self.refused({"contract": 2, "table": "t", "measures": []}))
        self.assertIn("file: table is the name of a table (schema.table is fine). Write a select in sql instead", self.refused({"contract": 2, "table": "t; drop", "measures": [{"name": "n", "sql": "count(*)"}]}))
        base = {"contract": 2, "table": "t", "measures": [{"name": "n", "sql": "count(*)", "synonyms": ["count"]}]}
        self.assertEqual(self.refused({**base, "time_column": "n"}), ["measure n: the name is already used by the time column"])
        self.assertEqual(self.refused({**base, "dimensions": [{"name": "d", "synonyms": ["count"]}]}), ["d: the synonym count is also one of n"])
        self.assertEqual(self.refused({**base, "dimensions": [{"name": "d", "synonyms": ["n"]}]}), ["d: the synonym n is a name of the file"])
        self.assertEqual(self.refused({**base, "dimensions": [{"name": "d", "synonyms": "x"}]}), ["dimension d: synonyms is a list of names (letters, digits and _)"])
        self.assertEqual(self.refused({**base, "measures": [{"name": "n", "sql": "sum(x)", "format": 2}]}), ['measure n: format 2 is not eur, pct, int, dec, a currency (usd, currency:USD) or a spreadsheet pattern such as #,##0.00'])
        self.assertEqual(self.refused({**base, "measures": [{"name": "n", "sql": "{n} + 1"}]}), ["measure n: a cycle, n -> n"])
        # How the variation of a measure reads: a ratio (the default) or absolute, nothing else
        for variation in ("ratio", "absolute"):
            Measures.load({**base, "measures": [{"name": "n", "sql": "count(*)", "variation": variation}]})
        for variation in ("points", None, 1):
            with self.subTest(variation=variation):
                self.assertEqual(self.refused({**base, "measures": [{"name": "n", "sql": "count(*)", "variation": variation}]}), ["measure n: variation is ratio or absolute"])
        self.assertEqual(str(MeasuresError(["a", "b"])), "The file of measures is refused:\n- a\n- b")

    def test_derived_measures_are_expanded_in_place(self):
        model = Measures.load(MODEL)
        self.assertEqual(model.expand("avg_order_value"), "(sum(revenue)) / nullif((count(*)), 0)")
        self.assertEqual(model.expand("web_share"), "(sum(revenue) filter (where channel = 'Web')) / (sum(revenue))")
        self.assertEqual(model.dictionary, {
            "measures": ["revenue", "web_revenue", "orders", "avg_order_value", "web_share"],
            "dimensions": ["country", "channel", "store", "year"],
            "attributes": ["city"],
            "synonyms": {"turnover": "revenue", "market": "country"},
        })

    def test_json_and_yaml_files(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "measures.json"
            path.write_text(json.dumps(MODEL), encoding="utf-8")
            self.assertEqual(Measures.load(path).dictionary, Measures.load(MODEL).dictionary)
            self.assertEqual(Measures.load(str(path)).to_dict(), MODEL)
            wrong = Path(folder) / "wrong.json"
            wrong.write_text(json.dumps({**MODEL, "contract": 3}), encoding="utf-8")
            with self.assertRaisesRegex(MeasuresError, r"^wrong\.json is refused:\n- file: contract is 2 \(this version of BI Components\), not 3$"):
                Measures.load(wrong)
        playground = Measures.load(PLAYGROUND)  # PyYAML is installed with the examples
        self.assertEqual(playground.dictionary["dimensions"], ["country", "channel", "category", "order_amount"])

    def test_yaml_without_pyyaml(self):
        real_import = builtins.__import__

        def no_yaml(name, *args, **kwargs):
            if name == "yaml":
                raise ImportError("No module named 'yaml'")
            return real_import(name, *args, **kwargs)

        with mock.patch.object(builtins, "__import__", no_yaml), self.assertRaisesRegex(ImportError, r'measures\.yaml is YAML: install PyYAML \(pip install "bi-components\[yaml\]"\), or write the file in JSON'):
            Measures.load(PLAYGROUND)

    def test_the_command(self):
        def run(*args):
            out, err = io.StringIO(), io.StringIO()
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = main(list(args))
            return code, out.getvalue(), err.getvalue()

        code, out, _ = run("measures", str(PLAYGROUND), "--json")
        self.assertEqual((code, json.loads(out)), (0, Measures.load(PLAYGROUND).to_dict()))
        code, out, _ = run("measures", str(PLAYGROUND))
        self.assertEqual((code, out), (0, Measures.load(PLAYGROUND).prompt_text() + "\n"))
        with tempfile.TemporaryDirectory() as folder:
            wrong = Path(folder) / "wrong.json"
            wrong.write_text('{"contract": 2, "table": "t", "measures": [{"name": "n", "sql": "{x}"}]}', encoding="utf-8")
            self.assertEqual(run("measures", str(wrong)), (1, "", "wrong.json is refused:\n- measure n: {x} is no measure of the file\n"))
            self.assertEqual(run("measures", str(Path(folder) / "missing.json"))[0], 1)
        for args in ((), ("check",), ("measures",), ("measures", "a.yaml", "b.yaml"), ("measures", "a.yaml", "--yaml")):
            with self.subTest(args=args):
                code, _, err = run(*args)
                self.assertEqual(code, 2)
                self.assertIn("Usage: python -m bi_components measures", err)
        self.assertEqual(run("--help")[0], 0)


@unittest.skipIf(duckdb is None, "DuckDB is not installed")
class EngineTest(unittest.TestCase):

    def setUp(self):
        self.connection = duckdb.connect(":memory:")
        self.connection.execute("create table orders (date date, country varchar, channel varchar, store varchar, city varchar, revenue double, discount double)")
        self.connection.executemany("insert into orders values (?, ?, ?, ?, ?, ?, ?)", ROWS)
        self.engine = MeasuresEngine(MODEL, self.connection, named_queries={"by_store": {"measures": ["revenue"], "dimensions": ["store"]}})
        if jsonschema is not None:
            self.engine.query = self.follows_the_contract(self.engine.query)

    def follows_the_contract(self, query):
        """Every answer, and every refusal as `Engine.answer` sends it (with the contract it adds), is valid against
        schema/answer.schema.json."""
        validator = jsonschema.Draft202012Validator(schema("answer"))

        def checked(spec, *args, **kwargs):
            try:
                answer = query(spec, *args, **kwargs)
            except QueryError as error:
                validator.validate({"contract": 2, "error": str(error)})
                raise
            validator.validate({"contract": 2, **answer})
            check_answer(spec, answer)  # its columns describe its rows, and each name of the query
            for column in answer.get("columns", []):  # a capabilities answer has none
                if column.get("role") in ("previous", "variation"):
                    self.assertTrue(all(isinstance(row.get(column["name"], 0), (int, float, type(None))) for row in answer["rows"]))
            return answer

        return checked

    def rows(self, spec, rights=None, **options):
        return self.engine.query(spec, rights=rights, **options)["rows"]

    def test_a_key_figure_and_its_columns(self):
        result = self.engine.query(semantic(measures=["revenue", "orders", "avg_order_value", "web_revenue", "web_share"]), rights=None)
        self.assertEqual(result["rows"], [{"revenue": 1060.0, "orders": 6, "avg_order_value": 1060 / 6, "web_revenue": 560.0, "web_share": 560 / 1060}])
        self.assertEqual(result["contract"], 2)
        self.assertEqual(result["columns"], [
            {"name": "revenue", "label": "Revenue", "format": "eur"},
            {"name": "orders", "format": "int"},
            {"name": "avg_order_value", "format": "eur"},
            {"name": "web_revenue", "format": "eur"},
            {"name": "web_share", "format": "pct"},
        ])
        self.assertEqual(result["meta"], {})  # nothing of the columns in meta any more

    def test_rows_by_dimensions_breakdown_and_attributes(self):
        rows = self.rows(semantic(measures=["revenue", "avg_order_value"], dimensions=["country"], sort_by="revenue"))
        self.assertEqual(rows, [
            {"country": "Spain", "revenue": 600.0, "avg_order_value": 300.0},
            {"country": "France", "revenue": 450.0, "avg_order_value": 150.0},  # computed on the group, not a sum of ratios
            {"country": "Italy", "revenue": 10.0, "avg_order_value": 10.0},
        ])
        long = self.rows(semantic(dimensions=["country", "channel"], filters={"country": "France"}))
        self.assertEqual(long, [{"country": "France", "channel": "Store", "revenue": 300.0}, {"country": "France", "channel": "Web", "revenue": 150.0}])
        result = self.engine.query(semantic(dimensions=["store"], attributes=["city"], sort_by="store", sort_ascending=True, limit=2), rights=None)
        self.assertEqual(result["rows"], [{"store": "M01", "city": "Madrid", "revenue": 600.0}, {"store": "P01", "city": "Paris", "revenue": 400.0}])
        self.assertEqual(result["columns"], [{"name": "store"}, {"name": "city", "label": "City"}, {"name": "revenue", "label": "Revenue", "format": "eur"}])
        self.assertEqual(self.rows(semantic(dimensions=["year"])), [{"year": 2025, "revenue": 400.0}, {"year": 2026, "revenue": 660.0}])
        self.assertEqual(self.rows(semantic(dimensions=["year"], filters={"year": [2025]})), [{"year": 2025, "revenue": 400.0}])
        with self.assertRaisesRegex(QueryError, "^city describes store: group by store to show it$"):
            self.engine.query(semantic(dimensions=["country"], attributes=["city"]), rights=None)

    def test_time_series_and_comparisons(self):
        result = self.engine.query(semantic(measures=["revenue", "avg_order_value"], date_granularity="month", date_range=["2026-01-01", "2026-02-28"], period_comparison_method="yoy"), rights=None)
        self.assertEqual(result["rows"], [
            {"date": "2026-01-01", "revenue": 250.0, "avg_order_value": 125.0, "revenue_prev": 100.0, "revenue_variation": 1.5, "avg_order_value_prev": 100.0, "avg_order_value_variation": 0.25},
            {"date": "2026-02-01", "revenue": 410.0, "avg_order_value": 205.0, "revenue_prev": 300.0, "revenue_variation": 110 / 300, "avg_order_value_prev": 300.0, "avg_order_value_variation": (205 - 300) / 300},
        ])
        self.assertEqual(result["columns"], [
            {"name": "date"},
            {"name": "revenue", "label": "Revenue", "format": "eur"},
            {"name": "avg_order_value", "format": "eur"},
            {"name": "revenue_prev", "role": "previous", "of": "revenue"},
            {"name": "revenue_variation", "role": "variation", "of": "revenue"},
            {"name": "avg_order_value_prev", "role": "previous", "of": "avg_order_value"},
            {"name": "avg_order_value_variation", "role": "variation", "of": "avg_order_value"},
        ])
        # sorted on the periods, as by default; the time column of the table is no name of the answer
        latest = self.rows(semantic(date_granularity="month", sort_by="date"))
        self.assertEqual([row["date"] for row in latest], ["2026-02-01", "2026-01-01", "2025-02-01", "2025-01-01"])
        mom = self.rows(semantic(date_range=["2026-02-01", "2026-02-28"], period_comparison_method="mom"))
        self.assertEqual(mom, [{"revenue": 410.0, "revenue_prev": 250.0, "revenue_variation": 160 / 250}])
        previous = self.rows(semantic(date_range=["2026-01-15", "2026-02-28"], period_comparison_method="prev_period"))
        self.assertEqual(previous[0]["revenue_prev"], 50.0)  # the 45 days before: 2025-12-01 to 2026-01-14
        whole = self.rows(semantic(period_comparison_method="yoy"))  # no period: the whole data, its first and last days
        self.assertEqual(whole, [{"revenue": 1060.0, "revenue_prev": 400.0, "revenue_variation": 660 / 400}])

    def test_the_period_column_is_date_whatever_the_time_column(self):
        self.connection.execute("create table sales as select date as ordered_at, revenue from orders")
        engine = MeasuresEngine({"contract": 2, "table": "sales", "time_column": "ordered_at", "dimensions": [{"name": "day", "sql": "cast(ordered_at as date)"}],
                                 "measures": [{"name": "revenue", "sql": "sum(revenue)"}]}, self.connection)
        result = engine.query(semantic(date_granularity="year", period_comparison_method="yoy", date_range=["2026-01-01", "2026-12-31"]), rights=None)
        self.assertEqual(result["rows"], [{"date": "2026-01-01", "revenue": 660.0, "revenue_prev": 400.0, "revenue_variation": 260 / 400}])
        self.assertEqual(result["columns"][0], {"name": "date"})
        with self.assertRaisesRegex(QueryError, "^Invalid sort_by: ordered_at$"):
            engine.query(semantic(date_granularity="year", sort_by="ordered_at"), rights=None)
        # date is the column of the periods: with date_granularity, no other name of the query may be date
        dated = MeasuresEngine({"contract": 2, "table": "sales", "time_column": "ordered_at", "dimensions": [{"name": "date", "sql": "ordered_at"}],
                                "measures": [{"name": "revenue", "sql": "sum(revenue)"}]}, self.connection)
        self.assertEqual(len(dated.query(semantic(dimensions=["date"]), rights=None)["rows"]), 6)  # without date_granularity, a dimension like any other
        with self.assertRaisesRegex(QueryError, "^date is the column of the periods of a time series: with date_granularity, no dimension, attribute or measure alias may be named date.$"):
            dated.query(semantic(dimensions=["date"], date_granularity="month"), rights=None)

    def test_a_variation_absolute_is_the_difference(self):
        """A rate read in points: `variation: absolute` in the file gives `cur - previous`, on the column of the measure
        too; null only when a value is missing, never because the previous value is 0."""
        model = {**MODEL, "measures": [*MODEL["measures"],
                                       {"name": "discount_rate", "sql": "sum(discount) / sum(revenue)", "format": "pct", "variation": "absolute"},
                                       {"name": "discounted", "sql": "count(*) filter (where discount > 0)", "variation": "absolute"}]}
        engine = MeasuresEngine(model, self.connection)
        result = engine.query(semantic(measures=["revenue", "discount_rate", "discounted"], date_range=["2026-01-01", "2026-01-31"], period_comparison_method="yoy"), rights=None)
        row = result["rows"][0]
        self.assertEqual(row["revenue_variation"], (250 - 100) / 100)  # a ratio, by default
        self.assertAlmostEqual(row["discount_rate_variation"], 0 / 250 - 0 / 100)
        self.assertEqual((row["discounted"], row["discounted_prev"], row["discounted_variation"]), (0, 0, 0))  # 0 - 0: not null
        february = engine.query(semantic(measures=["discount_rate"], date_range=["2026-02-01", "2026-02-28"], period_comparison_method="yoy"), rights=None)["rows"][0]
        self.assertAlmostEqual(february["discount_rate_variation"], 20 / 410 - 10 / 300)
        self.assertEqual(result["columns"][1:3], [
            {"name": "discount_rate", "format": "pct", "variation": "absolute"},
            {"name": "discounted", "variation": "absolute"},
        ])
        missing = engine.query(semantic(measures=["discounted"], dimensions=["country"], date_range=["2026-01-01", "2026-12-31"], period_comparison_method="yoy"), rights=None)["rows"]
        self.assertEqual({row["country"]: row["discounted_variation"] for row in missing}, {"France": 0 - 1, "Italy": None, "Spain": None})

    def test_a_comparison_without_a_period_on_a_shared_connection(self):
        """« All time » compared with last year, as a server asks it: its first and last days are read on a cursor
        of their own. On the connection itself, DuckDB refused the call while another thread queried ("connection is
        busy"), and the page showed « Query failed »."""

        class Busy:  # a connection another thread is using: only its cursors answer
            def __init__(self, connection):
                self.connection = connection

            def cursor(self):
                return self.connection.cursor()

            def execute(self, *args, **kwargs):
                raise duckdb.Error("connection is busy with another call")

        self.engine.connection = Busy(self.connection)
        self.assertEqual(self.rows(semantic(period_comparison_method="yoy")), [{"revenue": 1060.0, "revenue_prev": 400.0, "revenue_variation": 660 / 400}])
        self.engine.connection = self.connection
        from concurrent.futures import ThreadPoolExecutor

        def ask(index):
            spec = semantic(measures=["revenue", "orders"], period_comparison_method="yoy", date_granularity="month" if index % 2 else None)
            return self.engine.query(spec, rights=None)["rows"][-1]["revenue"]

        with ThreadPoolExecutor(8) as pool:
            answers = list(pool.map(ask, range(200)))
        self.assertEqual(set(answers[::2]), {1060.0})

    def test_values_of_a_dimension_and_the_total_row(self):
        self.assertEqual(self.rows({"contract": 2, "mode": "semantic", "measures": [], "dimensions": ["channel"]}), [{"channel": "Store"}, {"channel": "Web"}])
        self.assertEqual(self.rows({"contract": 2, "mode": "semantic", "measures": [], "dimensions": ["country"]}, {"country": ["Spain"]}), [{"country": "Spain"}])
        total = self.rows(semantic(measures=["revenue", "web_share"], filters={"channel": "Web"}))
        self.assertEqual(total, [{"revenue": 560.0, "web_share": 1.0}])

    def test_params_and_options(self):
        self.assertEqual(self.rows(semantic(params={"exclude_discounts": True}))[0]["revenue"], 360.0)
        self.assertEqual(self.rows(semantic(params={"exclude_discounts": False}))[0]["revenue"], 1060.0)
        self.assertEqual(self.rows(semantic(params={"min_amount": 200}))[0]["revenue"], 900.0)
        self.assertEqual(self.rows(semantic(params={"scope": "web"}))[0]["revenue"], 560.0)
        self.assertEqual(self.rows(semantic(params={"scope": "all"}))[0]["revenue"], 1060.0)
        # The options of a page: those named in params are applied, the others ignored
        self.assertEqual(self.rows(semantic(options={"exclude_discounts": True, "date_granularity": "month"}))[0]["revenue"], 360.0)
        self.assertEqual(self.rows(semantic(), options={"exclude_discounts": True})[0]["revenue"], 360.0)
        for params, message in (({"is_admin": True}, "Unknown params: is_admin"), ({"exclude_discounts": "yes"}, "Invalid value for param exclude_discounts"),
                                ({"scope": "everything"}, "Invalid value for param scope"), ({"min_amount": True}, "Invalid value for param min_amount")):
            with self.subTest(params=params), self.assertRaisesRegex(QueryError, f"^{message}$"):
                self.engine.query(semantic(params=params), rights=None)

    def test_rights_and_hostile_values(self):
        self.assertEqual({row["country"] for row in self.rows(semantic(dimensions=["country"]), {"country": ["France", "Italy"]})}, {"France", "Italy"})
        for rights in ({"country": []}, {"country": None}):
            with self.assertRaisesRegex(QueryError, "^Access denied"):
                self.engine.query(semantic(), rights=rights)
        with self.assertRaisesRegex(QueryError, "^Access denied: the rights of the viewer name password, which is not a dimension"):
            self.engine.query(semantic(), rights={"password": ["x"]})
        # rights is required on every path that reads data: None (every row) is written, never implied
        with self.assertRaisesRegex(TypeError, "rights"):
            self.engine.query(semantic())
        with self.assertRaisesRegex(TypeError, "rights"):
            self.engine.answer({"a": semantic()})
        with self.assertRaisesRegex(TypeError, "rights"):
            self.engine.query(semantic(), rights=["country"])
        self.assertEqual(self.rows(semantic(dimensions=["country"]), {}), self.rows(semantic(dimensions=["country"])))
        hostile = "x'); drop table orders; --"
        self.assertEqual(self.rows(semantic(dimensions=["country"], filters={"country": hostile})), [])
        self.assertEqual(self.connection.execute("select count(*) from orders").fetchone()[0], 6)

    def test_conditions(self):
        # {"between": [a, b]} with an open end, {"contains": "text"} without the case
        self.assertEqual(self.rows(semantic(dimensions=["year"], filters={"year": {"between": [2026, None]}})), [{"year": 2026, "revenue": 660.0}])
        self.assertEqual(self.rows(semantic(dimensions=["year"], filters={"year": {"between": [None, 2025]}})), [{"year": 2025, "revenue": 400.0}])
        self.assertEqual(self.rows(semantic(filters={"year": {"between": [2025, 2026]}}))[0]["revenue"], 1060.0)
        self.assertEqual(self.rows(semantic(dimensions=["country"], filters={"country": {"contains": "AN"}})), [{"country": "France", "revenue": 450.0}])
        # On a dimension the viewer is limited on, a condition never reaches a row outside the rights: Spain has an "a"
        within = self.rows(semantic(dimensions=["country"], filters={"country": {"contains": "a"}}), {"country": ["France", "Italy"]})
        self.assertEqual({row["country"] for row in within}, {"France", "Italy"})
        with self.assertRaisesRegex(QueryError, "^Access denied: no access to the requested country$"):
            self.engine.query(semantic(filters={"country": {"contains": "spa"}}), rights={"country": ["France", "Italy"]})
        for value in ({"between": [None, None]}, {"gt": 1}, {"contains": ""}):
            with self.subTest(value=value), self.assertRaisesRegex(QueryError, "^Filter values must be primitives"):
                self.engine.query(semantic(filters={"year": value}), rights=None)

    def test_refusals(self):
        for spec, message in (
            (semantic(measures=["salary"]), "Unknown measures: salary"),
            (semantic(dimensions=["city"]), "Unknown dimensions: city"),
            (semantic(attributes=["country"]), "Unknown attributes: country"),
            (semantic(filters={"password": "x"}), "Unknown dimension in filters: password"),
            (semantic(sql="select 1"), "Unexpected fields: sql"),
            ({"contract": 2, "mode": "table", "table": "orders", "measures": ["sum(revenue)"]}, "Only semantic queries are accepted"),
            ({"contract": 2, "mode": "named", "name": "users"}, "Unknown named query"),
            (semantic(sort_by="orders"), "Invalid sort_by: orders"),
        ):
            with self.subTest(spec=spec), self.assertRaisesRegex(QueryError, f"^{message}$"):
                self.engine.query(spec, rights=None)

    def test_capabilities(self):
        answer = self.engine.query({"contract": 2, "mode": "capabilities"}, rights=None)
        capabilities = answer["capabilities"]
        self.assertEqual(capabilities["modes"], ["semantic", "named"])
        self.assertEqual([comparison["name"] for comparison in capabilities["comparisons"]], ["yoy", "mom", "prev_period"])
        self.assertEqual(next(item for item in capabilities["dictionary"]["dimensions"] if item["name"] == "store"), {"name": "store"})  # never its SQL
        self.assertEqual(capabilities["params"]["min_amount"], {"type": "number"})  # never its where
        self.assertEqual(MeasuresEngine(MODEL, self.connection).capabilities()["modes"], ["semantic"])
        # Engine.answer gives it, with the contract; a query of another contract is refused
        self.assertEqual(self.engine.answer({"queries": {"c": {"contract": 2, "mode": "capabilities"}}}, rights=None), {"answers": {"c": {"contract": 2, **answer}}})
        with self.assertRaisesRegex(QueryError, "^This query is of contract 1: this engine answers contract 2"):
            self.engine.query({"contract": 1, "mode": "capabilities"}, rights=None)
        with self.assertRaisesRegex(QueryError, "^This query has no contract"):
            self.engine.query({"mode": "capabilities"}, rights=None)
        # A named query, or a query of another contract, is checked first: its name means nothing in another contract
        with self.assertRaisesRegex(QueryError, "^This query is of contract 1"):
            self.engine.query({"contract": 1, "mode": "named", "name": "unknown"}, rights=None)
        with self.assertRaisesRegex(QueryError, "^This query has no contract"):
            self.engine.query(semantic(contract=None), rights=None)

    def test_named_queries(self):
        rows = self.rows({"contract": 2, "mode": "named", "name": "by_store", "filters": {"country": "Spain"}, "measures": ["orders"]})
        self.assertEqual(rows, [{"store": "M01", "revenue": 600.0}])  # the stored definition wins
        self.assertEqual(len(self.rows("by_store")), 4)

    def test_a_model_without_time_column_and_on_a_select(self):
        model = Measures.load({"contract": 2, "sql": "select country, revenue from orders where revenue > 20;", "dimensions": [{"name": "country"}], "measures": [{"name": "revenue", "sql": "sum(revenue)"}]})
        engine = MeasuresEngine(model, self.connection)
        self.assertEqual(engine.query(semantic(dimensions=["country"]), rights=None)["rows"], [{"country": "France", "revenue": 450.0}, {"country": "Spain", "revenue": 600.0}])
        for spec in (semantic(date_range=["2026-01-01", "2026-01-31"]), semantic(date_granularity="month")):
            with self.subTest(spec=spec), self.assertRaisesRegex(QueryError, "^These measures have no time column: no period, no time series$"):
                engine.query(spec, rights=None)
        with self.assertRaisesRegex(QueryError, "^Invalid period_comparison_method: yoy$"):
            engine.query(semantic(period_comparison_method="yoy"), rights=None)

    def test_several_files(self):
        self.connection.execute("create table visits as select * from (values (date '2026-01-05', 'France', 10), (date '2026-01-06', 'Spain', 5)) v(date, country, visits)")
        visits = Measures.load({"contract": 2, "table": "visits", "time_column": "date", "dimensions": [{"name": "country"}], "measures": [{"name": "sessions", "sql": "sum(visits)"}]})
        engines = MeasuresEngine.combine(self.engine, MeasuresEngine(visits, self.connection))
        self.assertEqual(engines.query(semantic(measures=["sessions"], dimensions=["country"]), rights=None)["rows"], [{"country": "France", "sessions": 10}, {"country": "Spain", "sessions": 5}])
        self.assertEqual(engines.query(semantic(dimensions=["country"], limit=1), rights=None)["rows"], [{"country": "France", "revenue": 450.0}])
        self.assertEqual(engines.query("by_store", rights=None)["rows"][0]["store"], "M01")
        with self.assertRaisesRegex(QueryError, "^revenue and sessions come from two models$"):
            engines.query(semantic(measures=["revenue", "sessions"]), rights=None)
        with self.assertRaisesRegex(QueryError, "^Unknown measures: salary$"):
            engines.query(semantic(measures=["salary"]), rights=None)
        self.assertEqual(engines.dictionary["measures"], ["revenue", "web_revenue", "orders", "avg_order_value", "web_share", "sessions"])


if __name__ == "__main__":
    unittest.main()
