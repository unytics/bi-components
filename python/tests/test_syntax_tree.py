"""The check of expressions on their syntax tree, and the SQL in other dialects: `check="ast"`, `dialect=`.

    uv run --isolated --no-project --python 3.13 --with pyyaml --with sqlglot python -m unittest discover python/tests

They need sqlglot, and are skipped without it, but for the error that asks to install it.
"""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components import QueryError, sql, _syntax_tree as syntax_tree  # noqa: E402
from bi_components.sql import compile_sql, check_expression, check_table_spec  # noqa: E402
from bi_components._syntax_tree import validate_expression_tree  # noqa: E402

try:
    import sqlglot
except ImportError:
    sqlglot = None

FIXTURES = HERE.parents[1] / "tests" / "fixtures"
COLUMNS = ["date", "country", "revenue", "month"]
TABLES = {"sales": ["date", "region", "revenue", "amount", "getvariable", "Montant"]}
# The columns of the cases of check_expression, which name none: enough for the accepted ones to read as columns
COLUMNS_OF_CHECK_CASES = [*COLUMNS, "region", "created_at", "name", "status", "anything", "other"]
# Refused by the word check, accepted by the tree: the word check reads `e5` of `1e5` as a word, not as a number.
# With check="ast" both checks run, so the expression stays refused.
REFUSED_BY_WORDS_ONLY_LIST = ["revenue * 1e5"]


def fixtures(name: str) -> list[dict]:
    return json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))


@unittest.skipIf(sqlglot is None, "sqlglot is not installed")
class FixturesTest(unittest.TestCase):

    def test_every_refused_expression_of_the_fixtures_is_refused_by_the_tree(self):
        for fixture in fixtures("expressions"):
            if "error" not in fixture or fixture["expression"] in REFUSED_BY_WORDS_ONLY_LIST:
                continue
            columns = fixture.get("columns") or COLUMNS_OF_CHECK_CASES
            with self.subTest(fixture["name"]), self.assertRaises(QueryError):
                validate_expression_tree(fixture["expression"], columns)

    def test_every_accepted_expression_with_columns_is_accepted_by_the_tree(self):
        for fixture in fixtures("expressions"):
            if "error" in fixture or fixture["check"] != "validate_expression":
                continue
            with self.subTest(fixture["name"]):
                self.assertEqual(check_expression(fixture["expression"], fixture.get("columns", []), check="ast"), fixture["expression"])

    def test_both_checks_refuse_what_the_word_check_refuses(self):
        for fixture in fixtures("expressions"):
            if "error" in fixture and fixture["check"] == "validate_expression":
                with self.subTest(fixture["name"]), self.assertRaises(QueryError):
                    check_expression(fixture["expression"], fixture["columns"], check="ast")

    def test_the_strict_cases_of_compile_sql_give_the_same_sql_or_are_refused(self):
        # The DuckDB SQL is the one of the word check: the tree only refuses more
        for fixture in fixtures("compile_sql"):
            if (fixture.get("options") or {}).get("tables") is None:
                continue
            with self.subTest(fixture["name"]):
                if "error" in fixture:
                    with self.assertRaises(QueryError):
                        compile_sql(fixture["spec"], **fixture["options"], check="ast")
                elif "alias in date_column" in fixture["name"]:
                    # The word check lets `date as "x) or (1=1"` through, and the SQL it writes is not SQL
                    # (cast(date as "x) or (1=1" as date)): the statement, read whole, is refused
                    with self.assertRaisesRegex(QueryError, "cannot be read"):
                        compile_sql(fixture["spec"], **fixture["options"], check="ast")
                else:
                    self.assertEqual(compile_sql(fixture["spec"], **fixture["options"], check="ast"), fixture["sql"])

    def test_the_table_specs_refused_in_strict_mode_are_refused(self):
        for fixture in fixtures("table_spec"):
            if fixture["check"] == "validate_table_spec" and "error" in fixture:
                with self.subTest(fixture["name"]), self.assertRaises(QueryError):
                    check_table_spec(fixture["spec"], fixture["tables"], check="ast")


@unittest.skipIf(sqlglot is None, "sqlglot is not installed")
class HostileExpressionsTest(unittest.TestCase):
    """What a word check can miss: the tree refuses it, whatever its spelling."""

    def refused(self, expression: str, message: str = "", columns=TABLES["sales"]):
        with self.subTest(expression), self.assertRaisesRegex(QueryError, message):
            validate_expression_tree(expression, columns)

    def test_table_functions_and_unknown_functions(self):
        for expression in (
            "read_parquet('s3://bucket/x.parquet')", "READ_CSV('x')", "read_json_auto('x')", "glob('*')",
            "query_table('secrets')", "query('select 1')", "getvariable('secret')", "getenv('HOME')",
            "current_setting('s3_secret_access_key')", "sum(read_csv('x'))", "round(avg(revenue), length(read_text('x')))",
            "list_transform([1], x -> x)", "if(revenue > 0, 1, 0)", "date(revenue)",
        ):
            self.refused(expression)

    def test_a_column_named_like_a_function_is_a_column_not_a_call(self):
        # The word check accepts getvariable('x') when the table has a column getvariable; the tree sees a call
        self.assertEqual(validate_expression_tree("count(distinct getvariable)", TABLES["sales"]), "count(distinct getvariable)")
        self.refused("getvariable('x')", 'Forbidden function "getvariable"')
        with self.assertRaises(QueryError):
            check_expression("getvariable('x')", TABLES["sales"], check="ast")
        self.assertEqual(check_expression("getvariable('x')", TABLES["sales"]), "getvariable('x')")  # what the word check alone lets through
        with self.assertRaisesRegex(TypeError, "columns"):
            check_expression("revenue", check="ast")  # the syntax tree needs the columns
        with self.assertRaisesRegex(TypeError, "tables"):
            check_table_spec({"contract": 2, "mode": "table", "table": "sales", "measures": ["revenue"]}, check="ast")

    def test_casts(self):
        self.assertEqual(validate_expression_tree("cast(revenue as decimal(10, 2)) + revenue::double", TABLES["sales"]), "cast(revenue as decimal(10, 2)) + revenue::double")
        self.refused("cast(revenue as struct(a int))", "Forbidden type")
        self.refused("revenue::int[]", "Forbidden type")
        self.refused("cast(read_csv('x') as varchar)", "read_csv")
        self.refused("cast((select 1) as int)", "Sub-queries")

    def test_sub_queries_and_statements_however_nested(self):
        for expression in (
            "sum((select 1))", "revenue in (select revenue from secrets)", "exists(select 1)",
            "coalesce(revenue, (from secrets))", "revenue + (with x as (select 1) select * from x)",
            "(describe secrets)", "revenue; select 1", "revenue union all select pw from secrets",
            "count(*) filter (where (select true))",
        ):
            self.refused(expression)

    def test_columns_of_another_table_and_stars(self):
        self.refused("secrets.pw", "Only the columns of the table")
        self.refused("main.secrets.pw", "Only the columns of the table")
        self.refused("secrets.*")
        self.refused("*")
        self.refused("sum(*)")
        self.refused("columns('pw')")
        self.assertEqual(validate_expression_tree("count(*)", TABLES["sales"]), "count(*)")

    def test_quoted_and_unicode_identifiers(self):
        # A quoted name is a column like the same name unquoted (DuckDB ignores the case of both)
        self.assertEqual(validate_expression_tree('sum("revenue")', TABLES["sales"]), 'sum("revenue")')
        self.assertEqual(validate_expression_tree('sum("montant") + sum(MONTANT)', TABLES["sales"]), 'sum("montant") + sum(MONTANT)')
        self.refused('"password"', 'Unknown column "password"')
        self.refused('"revenue "', 'Unknown column "revenue "')
        self.refused("`revenue`", "Invalid SQL")
        self.refused("révenue", "Unknown column")
        self.refused("ｒｅｖｅｎｕｅ")
        self.refused("ſum(revenue)")  # sqlglot reads ſum as sum; DuckDB does not: refused, so that both agree
        self.refused("revenue­")  # a soft hyphen: invisible
        self.refused("read_csv᠎('x')")

    def test_comments_parameters_and_other_strings(self):
        for expression in (
            "revenue /* x */", "revenue -- x", "revenue + $1", "revenue + ?", "revenue + $name", "getvariable('x')",
            "$$x$$", "e'\\x'", "x'00'", "lambda x: x", "revenue ->> 'x'", "revenue[1]", "[revenue]",
            "{'a': revenue}", "revenue.field", "sum(revenue) over ()", "revenue total", "revenue as total as other",
        ):
            self.refused(expression)

    def test_what_is_allowed(self):
        for expression in (
            "sum(revenue) / nullif(count(distinct region), 0)",
            "sum(case when region = 'North' then revenue else 0 end)",
            "case region when 'North' then 1 else 2 end",
            "extract(year from date)", "date_trunc('month', date)", "date_part('year', date)", "strftime(date, '%Y-%m')",
            "date + interval 1 day", "date >= date '2026-01-01'", "region || ' (' || upper(region) || ')'",
            "region like 'N%' and not region ilike 's%' or region is null", "amount between 1 and 10",
            "region in ('North', 'South')", "-amount % 7", "round(avg(amount), 2) as average",
            "coalesce(ifnull(amount, 0), 1)", "substring(region from 2 for 3)", "any_value(region)", "revenue * 1e5",
        ):
            with self.subTest(expression):
                self.assertEqual(validate_expression_tree(expression, TABLES["sales"]), expression)

    def test_messages_are_for_the_author_of_the_dashboard(self):
        self.refused("read_parquet('x')", r'^Forbidden function "read_parquet" in expression: read_parquet\(\'x\'\)$')
        self.refused("(select 1)", r"^Sub-queries are not allowed in expression: \(select 1\)$")
        self.refused("password", r'^Unknown column "password" in expression: password$')
        self.refused("revenue -- x", r"^Comments are not allowed in expression: revenue -- x$")

    def test_the_allow_list_is_the_one_of_the_word_check(self):
        self.assertEqual(sql.SAFE_WORDS, sql.SAFE_FUNCTIONS | sql.SAFE_TYPES | sql.SAFE_KEYWORDS)
        functions, _, _ = syntax_tree._allowed()
        names = {cls.__name__ for cls in functions}
        for dangerous in ("Anonymous", "ReadCSV", "ReadParquet", "Select", "Subquery", "Lambda", "CurrentUser"):
            self.assertNotIn(dangerous, names)


@unittest.skipIf(sqlglot is None, "sqlglot is not installed")
class CompileTest(unittest.TestCase):
    SPEC = {"contract": 2, "mode": "table", "table": "sales", "measures": ["sum(revenue)"], "dimensions": ["region"], "sort_by": "sum(revenue)", "limit": 10}

    def test_a_hostile_expression_in_any_part_of_the_query_is_refused(self):
        call = "getvariable('x')"
        for part in ({"measures": [f"max({call})"]}, {"dimensions": [call]}, {"sort_by": call}, {"filters": {call: "x"}},
                     {"breakdown": call}, {"attributes": [call]}, {"date_column": call, "date_range": ["2026-01-01", "2026-01-31"]}):
            with self.subTest(part):
                self.assertTrue(compile_sql({**self.SPEC, **part}, tables=TABLES))  # what the word check alone lets through
                with self.assertRaisesRegex(QueryError, 'Forbidden function "getvariable"'):
                    compile_sql({**self.SPEC, **part}, tables=TABLES, check="ast")

    def test_the_options(self):
        with self.assertRaisesRegex(ValueError, "needs tables"):
            compile_sql(self.SPEC, check="ast")
        with self.assertRaisesRegex(ValueError, "check must be"):
            compile_sql(self.SPEC, tables=TABLES, check="tree")
        with self.assertRaises(ValueError):
            compile_sql(self.SPEC, dialect="no such dialect")

    def test_the_whole_statement_reads_the_table_of_the_query_only(self):
        self.assertTrue(syntax_tree._check_statement("select 1 from sales", table="sales"))
        with self.assertRaisesRegex(QueryError, "Unknown table: secrets"):
            syntax_tree._check_statement("select 1 from sales join secrets on true", table="sales")
        with self.assertRaisesRegex(QueryError, "not one query"):
            syntax_tree._check_statement("select 1 from sales; drop table sales", table="sales")
        with self.assertRaisesRegex(QueryError, "Comments"):
            syntax_tree._check_statement("select 1 /* x */ from sales", table="sales")
        self.assertTrue(compile_sql({**self.SPEC, "table": "main.sales"}, tables={"main.sales": ["region", "revenue"]}, check="ast"))

    def test_snowflake(self):
        self.assertEqual(
            compile_sql(self.SPEC, tables=TABLES, check="ast", dialect="snowflake"),
            'SELECT region AS "region", SUM(revenue) AS "sum(revenue)" FROM sales GROUP BY 1 ORDER BY SUM(revenue) DESC NULLS LAST LIMIT 10',
        )
        spec = {"contract": 2, "mode": "table", "table": "sales", "measures": ["sum(revenue)"], "date_granularity": "month",
                "date_range": ["2026-01-01", "2026-03-31"], "filters": {"region": ["North", "South"]}}
        self.assertEqual(
            compile_sql(spec, tables=TABLES, date_columns={"sales": "date"}, check="ast", dialect="snowflake"),
            "SELECT DATE_TRUNC('MONTH', date) AS \"date\", SUM(revenue) AS \"sum(revenue)\" FROM sales"
            " WHERE region IN ('North', 'South') AND CAST(date AS DATE) BETWEEN CAST('2026-01-01' AS DATE) AND CAST('2026-03-31' AS DATE)"
            " GROUP BY 1 ORDER BY DATE_TRUNC('MONTH', date) ASC",
        )

    def test_bigquery(self):
        self.assertEqual(
            compile_sql(self.SPEC, tables=TABLES, check="ast", dialect="bigquery"),
            "SELECT region AS `region`, SUM(revenue) AS `sum(revenue)` FROM sales GROUP BY 1 ORDER BY SUM(revenue) DESC LIMIT 10",
        )
        spec = {"contract": 2, "mode": "table", "table": "sales", "measures": ["count(*)"], "dimensions": ["strftime(date, '%Y')"],
                "filters": {"region": {"contains": "no"}}}
        sql_text = compile_sql(spec, tables=TABLES, check="ast", dialect="bigquery")
        self.assertIn("FORMAT_DATE('%Y', date) AS `strftime(date, '%Y')`", sql_text)
        self.assertIn("CONTAINS_SUBSTR(CAST(region AS STRING), 'no')", sql_text)

    def test_a_breakdown_in_another_dialect(self):
        spec = {**self.SPEC, "breakdown": "amount", "limit": 5}
        written = compile_sql(spec, tables=TABLES, check="ast", dialect="snowflake")
        self.assertTrue(written.startswith("WITH __by__ AS (SELECT region AS k, ROW_NUMBER() OVER"))
        self.assertIn("IS NOT DISTINCT FROM", written)

    def test_a_dialect_without_the_tree_check(self):
        # A query of your own code: written in the dialect, its expressions not checked
        self.assertEqual(compile_sql({"contract": 2, "mode": "table", "table": "t", "measures": ["sum(x)"]}, dialect="snowflake"), 'SELECT SUM(x) AS "sum(x)" FROM t')


class WithoutSqlglotTest(unittest.TestCase):

    def test_the_word_check_needs_nothing_and_the_tree_asks_for_the_extra(self):
        spec = {"contract": 2, "mode": "table", "table": "sales", "measures": ["sum(revenue)"]}
        with mock.patch.dict(sys.modules, {"sqlglot": None}):  # `import sqlglot` then fails
            self.assertEqual(compile_sql(spec, tables=TABLES), 'select sum(revenue) as "sum(revenue)"\nfrom sales')
            for call in (
                lambda: compile_sql(spec, tables=TABLES, check="ast"),
                lambda: compile_sql(spec, dialect="snowflake"),
                lambda: check_expression("revenue", ["revenue"], check="ast"),
                lambda: validate_expression_tree("revenue", ["revenue"]),
            ):
                with self.assertRaisesRegex(ImportError, r'pip install "bi-components\[sqlglot\]"'):
                    call()


if __name__ == "__main__":
    unittest.main()
