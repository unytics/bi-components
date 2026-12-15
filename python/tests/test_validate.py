"""The validator of dashboards in Python (`bi_components.validate`): the verdicts of the JavaScript one, and the checks
of the engine. No Node.js: the cases of tests/fixtures/validate_dashboard.json hold what src/validate.js says.

    python -m unittest python/tests/test_validate.py
"""

import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components import QueryError, load_measures  # noqa: E402
from bi_components.validate import _validate_dashboard as validate_dashboard  # noqa: E402
from bi_components.validate import _built_file, _scan_html  # noqa: E402

ROOT = HERE.parents[1]
FIXTURE = json.loads((ROOT / "tests" / "fixtures" / "validate_dashboard.json").read_text(encoding="utf-8"))
NAMES = {"dateColumns": "date_columns", "frozenOnly": "frozen_only"}  # the options in JavaScript -> in Python


def built() -> bool:
    try:
        _built_file("bi-components.manifest.json")
        return True
    except RuntimeError:
        return False


def options_of(options) -> dict:
    found = FIXTURE["options"][options] if isinstance(options, str) else options or {}
    return {NAMES.get(key, key): value for key, value in found.items()}


def without_messages(problems: list[dict]) -> list[dict]:
    return [{key: value for key, value in problem.items() if key != "message"} for problem in problems]


try:
    import sqlglot  # noqa: F401
    SQLGLOT = True
except ImportError:
    SQLGLOT = False
needs_sqlglot = unittest.skipUnless(SQLGLOT, 'needs sqlglot: pip install "bi-components[sqlglot]"')


@unittest.skipUnless(built(), "needs the built manifest (npm run build)")
class SameVerdictsTest(unittest.TestCase):
    """checks="browser": the errors and warnings of src/validate.js, with their lines and messages."""

    maxDiff = None

    def check(self, name: str, html: str, options, expected: dict, same_message: bool = True) -> None:
        result = validate_dashboard(html, checks="browser", **options_of(options))
        found = {"errors": result["errors"], "warnings": result["warnings"]}
        wanted = {"errors": expected["errors"], "warnings": expected["warnings"]}
        if not same_message:
            found = {key: without_messages(value) for key, value in found.items()}
            wanted = {key: without_messages(value) for key, value in wanted.items()}
        self.assertEqual(found, wanted, name)
        self.assertEqual(result["ok"], not result["errors"])

    def test_the_cases(self):
        self.assertGreater(len(FIXTURE["cases"]), 300)
        for case in FIXTURE["cases"]:
            with self.subTest(case["name"]):
                self.check(case["name"], case["html"], case.get("options"), case, case.get("same_message", True))

    def test_the_recorded_answers_and_the_examples(self):
        files = [item["file"] for item in FIXTURE["files"]]
        self.assertTrue(any(file.startswith("evals/answers/reference-run/") for file in files))
        self.assertTrue(any(file.startswith("evals/answers/blind-run/") for file in files))
        for item in FIXTURE["files"]:
            with self.subTest(item["file"]):
                html = (ROOT / item["file"]).read_text(encoding="utf-8")
                self.check(item["file"], html, item.get("options"), item)

    def test_every_rule_has_a_case(self):
        codes = {problem["code"] for case in FIXTURE["cases"] for problem in case["errors"] + case["warnings"]}
        source = (ROOT / "src" / "validate.js").read_text(encoding="utf-8")
        import re
        written = set(re.findall(r"(?:error|warning)\('([a-z-]+)'", source))
        self.assertEqual(written - codes, set(), "a code of src/validate.js no case of the fixture gives")


@unittest.skipUnless(built(), "needs the built manifest (npm run build)")
class ReadingTest(unittest.TestCase):
    """The HTML, read with html.parser: lines, attributes, what is skipped."""

    def test_tags_attributes_and_lines(self):
        tags = _scan_html('<p>\n<bar-chart measure="revenue"\n  stacked></bar-chart>')
        self.assertEqual(tags, [
            {"type": "open", "name": "bar-chart", "line": 2, "self_closed": False, "attributes": [
                {"name": "measure", "value": "revenue", "line": 2}, {"name": "stacked", "value": None, "line": 3}]},
            {"type": "close", "name": "bar-chart", "line": 3},
        ])

    def test_raw_text_comments_and_a_cut_answer(self):
        html = '<!-- <x-y></x-y> --><source-view name="v">select a<b-c</source-view>\n<script>"<y-z>"</script><score-card measure="a"'
        self.assertEqual([(tag["type"], tag["name"], tag["line"]) for tag in _scan_html(html, raw_text=["source-view"])],
                         [("open", "source-view", 1), ("close", "source-view", 1), ("open", "script", 2), ("close", "script", 2), ("open", "score-card", 2)])

    def test_hostile_input_stays_fast(self):
        import time
        size = 1 << 18
        start = time.perf_counter()
        for html in ["<" * size, "<a " * (size // 4), "<!--" * (size // 4), "<script>" * (size // 8), "<bar-chart " + 'a="x ' * (size // 8),
                     f"<a-{'b' * size}>", '<source-view name=a>' * (size // 32)]:
            validate_dashboard(html, checks="browser")
        self.assertLess(time.perf_counter() - start, 30)

    def test_wrong_options(self):
        html = '<bar-chart measure="nope"></bar-chart>'
        for dictionary in (["revenue"], "revenue", {}, {"measures": ["revenue"]}, {"metrics": "revenue"}):
            with self.assertRaisesRegex(TypeError, r"dictionary is \{ metrics, dimensions, attributes \}"):
                validate_dashboard(html, dictionary=dictionary)
        with self.assertRaisesRegex(TypeError, "synonyms"):
            validate_dashboard(html, dictionary={"metrics": [], "synonyms": {"a": ["b"]}})
        for tables in (["sales"], "sales", {"sales": "date"}, {"sales": None}):
            with self.assertRaisesRegex(TypeError, r"tables is \{ table: \[columns\] \}"):
                validate_dashboard(html, tables=tables)
        with self.assertRaisesRegex(TypeError, r"dateColumns is \{ table: column \}"):
            validate_dashboard(html, date_columns={"orders": ["date"]})
        with self.assertRaisesRegex(ValueError, 'Unknown setup "iframe": "page", "backend" or "sandbox"'):
            validate_dashboard(html, setup="iframe")
        with self.assertRaisesRegex(ValueError, "checks"):
            validate_dashboard(html, checks="all")
        for capabilities, message in (({"contract": "2", "modes": []}, 'contract is "1"'), ({"contract": "1", "modes": ["sql"]}, "modes is a list"),
                                      ({"contract": "1", "modes": [], "comparisons": [1]}, "1 is not a comparison")):
            with self.assertRaisesRegex(TypeError, message):
                validate_dashboard(html, capabilities=capabilities)


MEASURES = {
    "version": 1, "table": "orders", "time_column": "ordered_at",
    "dimensions": [{"name": "country", "sql": "country"}, {"name": "city", "sql": "city", "attribute_of": "country"}, {"name": "channel", "sql": "channel"}],
    "measures": [{"name": "revenue", "sql": "sum(amount)", "synonyms": ["turnover"]}, {"name": "orders", "sql": "count(*)"}],
    "params": {"scope": {"type": ["web", "all"]}},
}


@unittest.skipUnless(built(), "needs the built manifest (npm run build)")
class EngineTest(unittest.TestCase):
    """checks="engine" (the default): what the server would refuse, said before the dashboard is shown."""

    def errors(self, html: str, **options) -> list[tuple]:
        return [(error["code"], error["line"], error.get("tag")) for error in validate_dashboard(html, **options)["errors"]]

    def message(self, html: str, **options) -> str:
        errors = validate_dashboard(html, **options)["errors"]
        self.assertEqual(len(errors), 1, errors)
        return errors[0]["message"]

    def test_a_valid_dashboard_stays_valid(self):
        html = ('<period-filter></period-filter><value-filter dimension="channel"></value-filter>'
                '<score-card measure="revenue" compare="year" param-scope="web"></score-card>'
                '<line-chart measure="revenue, orders" time="month" sort-by="ordered_at"></line-chart>'
                '<data-table by="country" attributes="city" measure="revenue" sort-by="revenue desc" limit="20"></data-table>')
        self.assertEqual(validate_dashboard(html, setup="sandbox", measures=MEASURES), {"ok": True, "errors": [], "warnings": []})

    def test_the_queries_are_checked_as_the_engine_checks_them(self):
        dictionary = {"metrics": ["revenue", "orders"], "dimensions": ["country"]}
        # Sorted by a measure the chart does not ask for: the engine cannot sort on it
        html = '<bar-chart measure="revenue" by="country" sort-by="orders"></bar-chart>'
        self.assertEqual(validate_dashboard(html, dictionary=dictionary, checks="browser")["errors"], [])
        self.assertEqual(self.message(html, dictionary=dictionary), "The engine refuses the query of <bar-chart>: Invalid sort_by: orders.")
        # More rows than the engine gives
        self.assertEqual(self.message('<data-table by="country" measure="revenue" limit="50000"></data-table>'), "The engine refuses the query of <data-table>: Invalid limit.")
        self.assertEqual(self.errors('<data-table by="country" measure="revenue" limit="500"></data-table>', max_limit=100), [("refused-query", 1, "data-table")])
        # A key figure with an empty measure asks for nothing
        self.assertEqual(self.message('<score-card measure=""></score-card>'), "The engine refuses the query of <score-card>: metrics is required.")
        # A breakdown of more than 100 values
        self.assertEqual(self.message('<bar-chart table="sales" measure="count(*)" by="region" breakdown-by="day" breakdown-limit="500"></bar-chart>'), "Invalid limit.")

    def test_the_params_of_the_engine(self):
        self.assertIn("Invalid value for param scope", self.message('<score-card measure="revenue" param-scope="shop"></score-card>', measures=MEASURES))
        capabilities = {"contract": "1", "modes": ["semantic"], "params": {"scope": {"type": ["web", "all"]}}}
        self.assertIn("Invalid value for param scope", self.message('<score-card measure="revenue" param-scope="shop"></score-card>', capabilities=capabilities))
        self.assertEqual(self.errors('<score-card measure="revenue" param-scope="web"></score-card>', capabilities=capabilities), [])

    def test_the_file_of_measures(self):
        # An attribute shows a value of its dimension: without the dimension the engine refuses it
        self.assertEqual(self.message('<data-table measure="revenue" attributes="city"></data-table>', measures=MEASURES),
                         "The engine refuses the query of <data-table>: city describes country: group by country to show it.")
        no_time = {**MEASURES}
        del no_time["time_column"]
        self.assertEqual(self.message('<line-chart measure="revenue" time="month"></line-chart>', measures=no_time),
                         "The engine refuses the query of <line-chart>: These measures have no time column: no period, no time series.")
        # A Model, its JSON or its path; its names and capabilities are those of the browser checks too
        model = load_measures(MEASURES)
        for measures in (model, MEASURES):
            self.assertEqual(self.errors('<score-card measure="turnover"></score-card>', measures=measures), [("unknown-measure", 1, "score-card")])
        self.assertEqual(self.errors('<bar-chart table="orders" measure="sum(amount)" by="country"></bar-chart>', measures=model), [("mode-not-accepted", 1, "bar-chart")])

    def test_the_options_of_a_page_are_not_guessed(self):
        # measure-option was removed in 1.8.0: reported once, and no query is guessed for it
        self.assertEqual(self.errors('<line-chart measure-option="metric" time="month" sort-by="x"></line-chart>'), [("renamed", 1, "line-chart")])
        self.assertEqual(self.errors('<value-filter dimension="channel" choices="Web, Store"></value-filter>', measures=MEASURES), [])

    def test_a_tag_already_refused_is_refused_once(self):
        html = '<score-card measure="profit" limit="50000"></score-card>'
        self.assertEqual(self.errors(html, measures=MEASURES), [("unknown-measure", 1, "score-card")])

    def test_sql_without_sqlglot_is_checked_word_by_word(self):
        # The checks of the browser: a sub-query is refused whatever is installed
        self.assertEqual(self.errors('<score-card table="sales" measure="(select 1)"></score-card>'), [("invalid-table-query", 1, "score-card")])
        # A static page runs the SQL of its author
        self.assertEqual(self.errors('<score-card table="sales" measure="sum(revenue) +"></score-card>', setup="page"), [])

    @needs_sqlglot
    def test_sql_on_its_syntax_tree(self):
        tables = {"sales": ["date", "region", "revenue"]}
        # Words the word check accepts, a tree the engine refuses
        self.assertEqual(self.message('<score-card table="sales" measure="sum(revenue) +"></score-card>'), "Invalid SQL in expression: sum(revenue) +.")
        html = '<bar-chart table="sales" measure="sum(revenue) as revenue" by="region" sort-by="revenue.region"></bar-chart>'
        self.assertEqual(validate_dashboard(html, tables=tables, checks="browser")["errors"], [])
        self.assertIn('Only the columns of the table are allowed, not "revenue.region"', self.message(html, tables=tables))
        self.assertEqual(self.errors('<bar-chart table="sales" measure="sum(revenue)" by="region" date-column="date" time="month"></bar-chart>', tables=tables), [])

    def test_the_eval_answers_valid_in_the_browser_stay_valid(self):
        """The recorded answers the JavaScript validator accepts: the engine accepts their queries too."""
        options = options_of("evals")
        for item in FIXTURE["files"]:
            if item["options"] == "evals" and not item["errors"]:
                with self.subTest(item["file"]):
                    html = (ROOT / item["file"]).read_text(encoding="utf-8")
                    self.assertEqual(validate_dashboard(html, **options)["errors"], [])

    def test_query_error_is_the_error_of_the_package(self):
        self.assertTrue(issubclass(QueryError, ValueError))


if __name__ == "__main__":
    unittest.main()
