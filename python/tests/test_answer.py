"""`bi_components.answer`: the columns of an answer of contract 2, read in one place (the port of src/answer.js,
whose tests/answer.test.mjs runs the same cases): the helpers, `columns_for`, and each refusal of `check_answer`.

    python3 -m unittest discover python/tests
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "src"))

import bi_components  # noqa: E402
from bi_components.answer import (  # noqa: E402
    DATE, bin_width, check_answer, check_date_name, columns_for, comparison_note, format_of, holds_variations, label_of,
    previous_column, variation_column, variation_format,
)

# The example of the contract: a time series by country, with a comparison, of a rate read in points
SPEC = {"contract": 2, "mode": "semantic", "measures": ["placement_rate"], "dimensions": ["country"], "date_granularity": "month",
        "period_comparison_method": "yoy"}
ANSWER = {
    "contract": 2,
    "columns": [
        {"name": "date"},
        {"name": "country", "label": "Country"},
        {"name": "placement_rate", "label": "Placement rate", "format": "pct", "variation": "absolute"},
        {"name": "placement_rate_prev", "role": "previous", "of": "placement_rate"},
        {"name": "placement_rate_variation", "role": "variation", "of": "placement_rate"},
    ],
    "rows": [{"date": "2026-10-01", "country": "France", "placement_rate": 0.32, "placement_rate_prev": 0.30, "placement_rate_variation": 0.02}],
    "meta": {"sql": "...", "computed_at": "2026-12-16T09:00:00Z"},
}
NO_COLUMNS = ('The answer has no columns: contract 2 describes each column of the rows in "columns" '
              "(https://unytics.io/bi-components/reference/query-contract/#the-answer).")
DATE_TAKEN = "date is the column of the periods of a time series: with date_granularity, no dimension, attribute or measure alias may be named date."


class HelpersTest(unittest.TestCase):
    """What a script reads of an answer, without reading its structure."""

    def test_they_are_exported_at_the_root_of_the_package(self):
        for name in ("columns_for", "label_of", "format_of", "check_answer"):
            self.assertIn(name, bi_components.__all__)
            self.assertIs(getattr(bi_components, name), globals()[name])

    def test_label_of(self):
        self.assertEqual(label_of(ANSWER, "country"), "Country")
        self.assertEqual(label_of(ANSWER, "date"), "date")  # no label: its name
        self.assertEqual(label_of(ANSWER, "unknown"), "unknown")
        self.assertEqual(label_of({}, "revenue"), "revenue")

    def test_format_of(self):
        self.assertEqual(format_of(ANSWER, "placement_rate"), "pct")
        self.assertEqual(format_of(ANSWER, "placement_rate", "dec"), "dec")  # the format attribute of the tag wins
        self.assertEqual(format_of(ANSWER, "placement_rate_prev"), "pct")  # the period compared with: its measure's
        self.assertEqual(format_of(ANSWER, "placement_rate_variation"), "pct")  # absolute: the format of its measure
        self.assertIsNone(format_of(ANSWER, "country"))
        self.assertIsNone(format_of(ANSWER, "unknown"))
        ratio = {"columns": [{"name": "revenue", "format": "eur"}, {"name": "revenue_variation", "role": "variation", "of": "revenue"}]}
        self.assertEqual(format_of(ratio, "revenue_variation"), "pct")  # a ratio reads as a percentage
        absolute = {"columns": [{"name": "orders", "format": "int", "variation": "absolute"}, {"name": "orders_variation", "role": "variation", "of": "orders"}]}
        self.assertEqual(format_of(absolute, "orders_variation"), "int")

    def test_the_columns_of_a_comparison_by_their_role_whatever_their_name(self):
        self.assertEqual(previous_column(ANSWER, "placement_rate"), "placement_rate_prev")
        self.assertEqual(variation_column(ANSWER, "placement_rate"), "placement_rate_variation")
        renamed = {"columns": [{"name": "revenue"}, {"name": "last_year", "role": "previous", "of": "revenue"}]}
        self.assertEqual(previous_column(renamed, "revenue"), "last_year")
        self.assertIsNone(variation_column(renamed, "revenue"))  # then the component computes it from previous
        self.assertIsNone(previous_column(renamed, "orders"))

    def test_comparison_note(self):
        # What the engine says of its comparison: the note of the variation, else of the previous value (`comparisonNote`)
        def noted(previous=None, variation=None):
            return {"columns": [{"name": "revenue"},
                                {"name": "revenue_prev", "role": "previous", "of": "revenue", **({"note": previous} if previous else {})},
                                {"name": "revenue_variation", "role": "variation", "of": "revenue", **({"note": variation} if variation else {})}]}
        self.assertEqual(comparison_note(noted("Date to date", "Comparable days"), "revenue"), "Comparable days")
        self.assertEqual(comparison_note(noted(" Date to date "), "revenue"), "Date to date")
        self.assertIsNone(comparison_note(noted(), "revenue"))
        self.assertIsNone(comparison_note({"columns": [{"name": "revenue", "note": "x"}]}, "revenue"))

    def test_variation_format(self):
        self.assertEqual(variation_format(ANSWER, "placement_rate"), "absolute")
        self.assertEqual(variation_format(ANSWER, "placement_rate", "ratio"), "ratio")  # the attribute of the tag wins
        self.assertEqual(variation_format(ANSWER, "country"), "ratio")  # by default
        self.assertEqual(variation_format(ANSWER, "placement_rate", ""), "absolute")
        with self.assertRaisesRegex(ValueError, '^variation is ratio or absolute, not "points"$'):
            variation_format(ANSWER, "placement_rate", "points")

    def test_bin_width(self):
        answer = {"columns": [{"name": "amount", "bin_width": 50}, {"name": "orders"}, {"name": "zero", "bin_width": 0}, {"name": "flag", "bin_width": True}]}
        self.assertEqual(bin_width(answer, "amount"), 50)
        self.assertIsNone(bin_width(answer, "orders"))
        self.assertIsNone(bin_width(answer, "zero"))
        self.assertIsNone(bin_width(answer, "flag"))


class ColumnsForTest(unittest.TestCase):
    """The columns of the answer to a query, from the query alone: what compile_sql selects."""

    def test_the_names_of_the_query_in_the_order_of_the_columns(self):
        self.assertEqual(columns_for({"mode": "semantic", "measures": ["revenue"], "dimensions": ["country"], "attributes": ["city"]}),
                         [{"name": "country"}, {"name": "city"}, {"name": "revenue"}])
        self.assertEqual(columns_for(SPEC, labels={"country": "Country", "placement_rate": "Placement rate"}, formats={"placement_rate": "pct"}, variations={"placement_rate": "absolute"},
                                     variation_columns=True), ANSWER["columns"])
        self.assertEqual(columns_for({"mode": "named", "name": "top"}), [])

    def test_a_comparison_the_variation_column_only_when_asked(self):
        # Without variation_columns, the previous period alone: the components compute the variation from it
        spec = {"mode": "semantic", "measures": ["revenue", "orders"], "period_comparison_method": "year"}
        self.assertEqual(columns_for(spec), [{"name": "revenue"}, {"name": "orders"},
                                             {"name": "revenue_prev", "role": "previous", "of": "revenue"},
                                             {"name": "orders_prev", "role": "previous", "of": "orders"}])
        self.assertEqual(columns_for(spec, variation_columns=True), [
            {"name": "revenue"}, {"name": "orders"},
            {"name": "revenue_prev", "role": "previous", "of": "revenue"}, {"name": "revenue_variation", "role": "variation", "of": "revenue"},
            {"name": "orders_prev", "role": "previous", "of": "orders"}, {"name": "orders_variation", "role": "variation", "of": "orders"},
        ])
        self.assertEqual(columns_for({"measures": ["revenue"]}, variation_columns=True), [{"name": "revenue"}])

    def test_holds_variations_reads_the_first_row(self):
        spec = {"mode": "semantic", "measures": ["revenue"], "period_comparison_method": "year"}
        self.assertTrue(holds_variations(spec, [{"revenue": 1, "revenue_prev": 1, "revenue_variation": None}]))
        self.assertFalse(holds_variations(spec, [{"revenue": 1, "revenue_prev": 1}]))
        self.assertFalse(holds_variations(spec, []))
        self.assertFalse(holds_variations({"measures": ["revenue"]}, [{"revenue": 1, "revenue_variation": 0.1}]))

    def test_a_table_mode_query(self):
        spec = {"mode": "table", "table": "sales", "measures": ["sum(ca) as CA", "count(*)"], "dimensions": ["region"], "breakdown": "channel"}
        self.assertEqual(columns_for(spec), [{"name": "region"}, {"name": "channel"}, {"name": "sum(ca) as CA", "label": "CA"}, {"name": "count(*)"}])
        # A time series in breakdown: the periods in place of the dimensions, as compile_sql writes it
        self.assertEqual(columns_for({**spec, "date_granularity": "month"}), [{"name": "date"}, {"name": "channel"}, {"name": "sum(ca) as CA", "label": "CA"}, {"name": "count(*)"}])
        # normalized: shares; bins: the width of the bins on the dimension cut
        self.assertEqual(columns_for({"mode": "table", "table": "t", "measures": ["sum(x)"], "dimensions": ["d"], "normalized": True}), [{"name": "d"}, {"name": "sum(x)", "format": "pct"}])
        self.assertEqual(columns_for({"mode": "table", "table": "t", "measures": ["count(*)"], "dimensions": ["amount"], "bins": {"amount": 50}}),
                         [{"name": "amount", "bin_width": 50}, {"name": "count(*)"}])
        self.assertEqual(columns_for({"mode": "table", "table": "t", "measures": ["sum(x)"], "dimensions": ["d"]}, labels={"sum(x)": "X"}, formats={"sum(x)": "eur"}),
                         [{"name": "d"}, {"name": "sum(x)", "label": "X", "format": "eur"}])

    def test_refusals(self):
        with self.assertRaisesRegex(ValueError, "^columns_for reads a query$"):
            columns_for("top")
        with self.assertRaisesRegex(ValueError, '^revenue: variation is ratio or absolute, not "points"$'):
            columns_for({"measures": ["revenue"]}, variations={"revenue": "points"})
        with self.assertRaises(ValueError) as refused:
            columns_for({"measures": ["revenue"], "dimensions": ["date"], "date_granularity": "day"})
        self.assertEqual(str(refused.exception), DATE_TAKEN)

    def test_date_taken(self):
        for spec in ({"dimensions": ["date"]}, {"attributes": ["date"]}, {"breakdown": "date"}, {"measures": ["date"]}, {"measures": ["max(day) as date"]},
                     {"measures": ['max(day) as "date"']}):
            with self.subTest(spec=spec), self.assertRaises(ValueError) as refused:
                check_date_name({**spec, "date_granularity": "month"})
            self.assertEqual(str(refused.exception), DATE_TAKEN)
            self.assertEqual(check_date_name(spec), spec)  # without date_granularity, date is a name like any other
        self.assertEqual(DATE, "date")


class CheckAnswerTest(unittest.TestCase):
    """An answer checked against its query: each refusal of the contract, with its message."""

    def refused(self, spec, answer) -> str:
        with self.assertRaises(ValueError) as refused:
            check_answer(spec, answer)
        return str(refused.exception)

    def test_an_answer_that_follows_the_contract(self):
        self.assertIs(check_answer(SPEC, ANSWER), ANSWER)
        self.assertEqual(check_answer(SPEC, {**ANSWER, "rows": []})["rows"], [])  # columns even with no row
        error = {"contract": 2, "error": "Unknown measures: salary"}
        self.assertIs(check_answer(SPEC, error), error)  # an error passes as it is
        # Without a variation column: the component computes it from previous
        self.assertTrue(check_answer(SPEC, {**ANSWER, "columns": ANSWER["columns"][:4], "rows": []}))

    def test_no_columns(self):
        self.assertEqual(self.refused(SPEC, {"contract": 2, "rows": []}), NO_COLUMNS)
        self.assertEqual(self.refused(SPEC, {"contract": 2, "columns": {"date": {}}, "rows": []}), NO_COLUMNS)

    def test_a_name_of_the_query_without_a_column(self):
        spec = {"mode": "semantic", "measures": ["revenue"], "dimensions": ["country"]}
        self.assertEqual(self.refused(spec, {"columns": [], "rows": []}), 'The answer does not describe country, revenue in "columns": each name of the query has a column.')
        table = {"mode": "table", "table": "t", "measures": ["sum(x)"], "dimensions": ["d"], "attributes": ["a"], "breakdown": "b"}
        self.assertEqual(self.refused(table, {"columns": [{"name": "d"}, {"name": "sum(x)"}], "rows": []}),
                         'The answer does not describe a, b in "columns": each name of the query has a column.')
        self.assertTrue(check_answer({"mode": "named", "name": "top"}, {"columns": [{"name": "anything"}], "rows": [{"anything": 1}]}))  # named: any columns

    def test_a_meta_key_of_contract_1(self):
        columns = ANSWER["columns"]
        for meta, message in (
            ({"formats": {"revenue": "eur"}}, 'meta.formats is contract 1: write it as "format" on the column revenue (contract 2).'),
            ({"labels": {"revenue": "Revenue"}}, 'meta.labels is contract 1: write it as "label" on the column revenue (contract 2).'),
            ({"comparisons": {"revenue": "revenue_prev"}}, 'meta.comparisons is contract 1: write it as a column with role: "previous" and of: "revenue" (contract 2).'),
            ({"bins": {"amount": 50}}, 'meta.bins is contract 1: write it as "bin_width" on the column amount (contract 2).'),
            ({"time_col": "day"}, 'meta.time_col is contract 1: write the periods in the column "date" (contract 2).'),
        ):
            with self.subTest(meta=meta):
                self.assertEqual(self.refused(SPEC, {"columns": columns, "rows": [], "meta": meta}), message)
        # Even an answer without columns: the meta of contract 1 says what to write
        self.assertTrue(self.refused(SPEC, {"rows": [], "meta": {"formats": {}}}).startswith("meta.formats is contract 1"))

    def test_a_role_without_a_measure_of_the_query(self):
        spec = {"mode": "semantic", "measures": ["revenue"], "period_comparison_method": "yoy"}
        for column in ({"name": "revenue_prev", "role": "previous"}, {"name": "revenue_prev", "role": "previous", "of": "orders"}):
            with self.subTest(column=column):
                self.assertEqual(self.refused(spec, {"columns": [{"name": "revenue"}, column], "rows": []}),
                                 'The column revenue_prev has role "previous" but of names no measure of the query.')
        self.assertEqual(self.refused(spec, {"columns": [{"name": "revenue"}, {"name": "delta", "role": "variation", "of": "country"}], "rows": []}),
                         'The column delta has role "variation" but of names no measure of the query.')

    def test_a_time_series_without_date(self):
        spec = {"mode": "semantic", "measures": ["revenue"], "date_granularity": "month"}
        self.assertEqual(self.refused(spec, {"columns": [{"name": "month"}, {"name": "revenue"}], "rows": []}),
                         'A query with date_granularity is answered with its periods in the column "date"; this answer has none.')

    def test_date_taken_is_refused_by_the_producers(self):
        # check_date_name is the refusal of the query; columns_for, compile_sql and sanitize_spec call it
        from bi_components.errors import QueryError
        from bi_components.spec import sanitize_spec
        from bi_components.sql import compile_sql

        with self.assertRaises(QueryError) as refused:
            sanitize_spec({"contract": 2, "mode": "semantic", "measures": ["revenue"], "dimensions": ["date"], "date_granularity": "month"})
        self.assertEqual(str(refused.exception), DATE_TAKEN)
        with self.assertRaises(QueryError) as refused:
            compile_sql({"mode": "table", "table": "t", "measures": ["max(day) as date"], "date_granularity": "month", "date_column": "day"})
        self.assertEqual(str(refused.exception), DATE_TAKEN)
        self.assertEqual(sanitize_spec({"contract": 2, "mode": "semantic", "measures": ["revenue"], "date_granularity": "month", "sort_by": "date"})["sort_by"], "date")
        self.assertIn('as "date"', compile_sql({"mode": "table", "table": "t", "measures": ["sum(x)"], "date_granularity": "month", "date_column": "created_at"}))

    def test_what_the_columns_must_be(self):
        self.assertEqual(self.refused(SPEC, {"columns": [{"label": "x"}], "rows": []}),
                         'Each entry of "columns" is an object with a name: { "name": "revenue", "label": "Revenue" }.')
        self.assertEqual(self.refused(SPEC, {"columns": ["date"], "rows": []}),
                         'Each entry of "columns" is an object with a name: { "name": "revenue", "label": "Revenue" }.')
        self.assertEqual(self.refused(SPEC, {"columns": [{"name": "placement_rate", "variation": "points"}], "rows": []}),
                         'The column placement_rate: variation is ratio or absolute, not "points".')
        self.assertEqual(self.refused(SPEC, {"columns": [{"name": "x", "role": "delta"}], "rows": []}),
                         'The column x has role "delta": a role is previous or variation (with of), or in mode named measure or dimension.')
        self.assertEqual(self.refused(SPEC, {"columns": [{"name": "x", "role": "measure"}], "rows": []}),
                         'The column x has role "measure": only the answer to a query of mode named says it; the query names its measures and dimensions.')
        named = {"mode": "named", "name": "top"}
        self.assertTrue(check_answer(named, {"columns": [{"name": "store", "role": "dimension"}, {"name": "sales", "role": "measure"},
                                                         {"name": "sales_prev", "role": "previous", "of": "sales"}], "rows": []}))

    def test_a_note_is_a_text(self):
        noted = {**ANSWER, "columns": [{**column, "note": "Comparable days, constant scope"} if column.get("role") else column for column in ANSWER["columns"]]}
        self.assertIs(check_answer(SPEC, noted), noted)
        self.assertTrue(check_answer(SPEC, {**ANSWER, "columns": [*ANSWER["columns"], {"name": "x", "note": "Any column"}]}))
        for value, shown in (("", '""'), ("  ", '"  "'), (3, "3"), (None, "null")):
            with self.subTest(note=value):
                self.assertEqual(self.refused(SPEC, {**ANSWER, "columns": [*ANSWER["columns"], {"name": "x", "note": value}]}),
                                 f'The column x has note {shown}: a note is a text that says how the comparison was made ("date to date"), or no note at all.')

    def test_a_key_of_the_rows_that_columns_does_not_describe(self):
        self.assertEqual(self.refused(SPEC, {**ANSWER, "rows": [{**ANSWER["rows"][0], "margin": 1, "cost": 2}]}),
                         'The rows hold margin, cost, which "columns" does not describe: each key of the rows has a column.')

    def test_a_variation_column_that_no_row_holds(self):
        spec = {"contract": 2, "mode": "semantic", "measures": ["revenue"], "period_comparison_method": "year"}
        columns = columns_for(spec, variation_columns=True)
        self.assertEqual(self.refused(spec, {"contract": 2, "columns": columns, "rows": [{"revenue": 110, "revenue_prev": 100}]}),
                         'The column revenue_variation has role "variation" but no row holds it: write its values, '
                         "or leave it out and the components compute the variation from the previous value.")
        # Held by one row, null or not, it passes; with no rows there is nothing to check
        self.assertTrue(check_answer(spec, {"columns": columns, "rows": [{"revenue": 1, "revenue_prev": None},
                                                                         {"revenue": 110, "revenue_prev": 100, "revenue_variation": None}]}))
        self.assertTrue(check_answer(spec, {"columns": columns, "rows": []}))
        # A previous column that no row holds is not refused
        self.assertTrue(check_answer(spec, {"columns": columns_for(spec), "rows": [{"revenue": 110}]}))


if __name__ == "__main__":
    unittest.main()
