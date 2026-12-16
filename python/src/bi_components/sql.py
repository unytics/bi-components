"""Compiles a QuerySpec (`mode: "table"`) into a DuckDB SQL query: a port of `src/connectors/sql_compiler.js`.

This is the only place where SQL strings are built: BI components never see SQL.
Pure functions, no dependency. The functions come in the order of the JavaScript file, with its comments,
so the two can be read side by side. The cases of `tests/fixtures/` run in both languages: the same query
gives the same SQL, character for character, and is refused with the same message.

Two options need sqlglot (`pip install "bi-components[sqlglot]"`, see _syntax_tree.py): `check="ast"` checks each
expression on its syntax tree as well, and `dialect="snowflake"` writes the SQL for another database than DuckDB.
"""

from __future__ import annotations

import math
import re
from typing import Any

from ._js import SPACE, fail, is_blank, is_number, length, number_text, parse_int, pattern, text, truthy
from .answer import DATE
from .spec import _check_date_name, _is_condition

__all__ = [
    "compile_sql", "check_expression", "check_table_spec",
]


# ---------------------------------------------------------------------------
# From src/query_spec.js: the two functions the compiler needs
# ---------------------------------------------------------------------------

# The alias: a name in double quotes, or words of letters and digits separated by spaces, the first starting with a
# letter ("CA 2025", "Évolution"). Letters of any language: compiled without re.ASCII, `\s` and `\S` as in JavaScript,
# and [aA][sS] rather than re.IGNORECASE, which would read "aſ" as "as".
_ALIAS = re.compile(r'(.*[^{s}])[{s}]+[aA][sS][{s}]+(?:"([^"]+)"|([^\W\d]\w*(?: +\w+)*))'.format(s=SPACE), re.DOTALL)


# "sum(ca) as ca" -> { expression: "sum(ca)", alias: "ca" }  (only a top-level, trailing alias)
def _split_alias(value: Any) -> dict[str, str | None]:
    value = "" if value is None else text(value)
    match = _ALIAS.fullmatch(value)
    if match and match[1].count("(") == match[1].count(")"):  # balanced: the alias is not inside a call such as cast(x as date)
        return {"expression": match[1], "alias": match[2] or match[3]}
    return {"expression": value, "alias": None}


_AGGREGATE = pattern(
    r"\b(sum|avg|mean|min|max|count|median|mode|any_value|first|last|arg_max|arg_min|max_by|min_by|string_agg|group_concat|listagg|list|array_agg"
    r"|product|bool_and|bool_or|bit_and|bit_or|bit_xor|histogram|entropy|kurtosis|skewness|mad|corr|stddev\w*|var_\w+|variance|covar_\w+|regr_\w+"
    r"|quantile\w*|percentile_\w+|approx_\w+)\s*\(",
    re.IGNORECASE,
)


def _is_aggregate(expression: Any) -> bool:
    return _AGGREGATE.search(text(expression) if truthy(expression) else "") is not None


# ---------------------------------------------------------------------------
# src/connectors/sql_compiler.js
# ---------------------------------------------------------------------------

# The SQL of a measure / dimension written with an alias: "sum(ca) as ca" -> "sum(ca)".
# Result columns are always named after the full string of the spec, so the alias never reaches the SQL.
def _sql(value: Any) -> str:
    return _split_alias(value)["expression"]


_DATE = pattern(r"\d{4}-\d{2}-\d{2}")
_WORD = pattern(r"\w+")


# A spec that went through `sanitize_spec` holds lists and a dict where they are expected. One written by hand
# may not: where the JavaScript stops on a TypeError, or reads a text as a list of letters, this port refuses.
def _list(spec: dict, key: str) -> list:
    value = spec.get(key)
    if not truthy(value):
        return []
    return list(value) if isinstance(value, (list, tuple)) else fail(f"{key} must be a list of strings")


def _filters(spec: dict) -> dict:
    filters = spec.get("filters")
    if not truthy(filters):
        return {}
    return filters if isinstance(filters, dict) else fail("filters must be an object")


def _literal(value: Any) -> str:
    if is_number(value) and value == value and value not in (float("inf"), float("-inf")):
        return number_text(value)
    if isinstance(value, bool):
        return text(value)
    return "'" + text(value).replace("'", "''") + "'"


def _alias(name: Any) -> str:
    return '"' + text(name).replace('"', '""') + '"'


# A filter that is a condition (see `is_condition` in spec.py), its values written by _literal():
#   {"between": [10, 100]} -> amount between 10 and 100; [10, None] -> amount >= 10; [None, 100] -> amount <= 100
#   {"contains": "dup"}    -> contains(lower(cast(name as varchar)), lower('dup'))
def _condition_sql(column: str, dimension: Any, value: Any) -> str:
    if not _is_condition(value):
        fail(f'Invalid filter on {text(dimension)[:50]}: write a value, a list, {{ "between": [from, to] }} or {{ "contains": "text" }}')
    if "contains" in value:
        return f"contains(lower(cast({column} as varchar)), lower({_literal(value['contains'])}))"
    start, end = value["between"]
    if start is not None and end is not None:
        return f"{column} between {_literal(start)} and {_literal(end)}"
    return f"{column} >= {_literal(start)}" if start is not None else f"{column} <= {_literal(end)}"


def _where_clause(spec: dict, date_columns: dict[str, str] | None = None) -> str:
    conditions = []
    if truthy(spec.get("where")):
        conditions.append(f"({text(spec['where'])})")
    for dimension, value in _filters(spec).items():
        # A filter key may be an expression (date_trunc('month', date)): it is isolated in parentheses
        # so that it can never change the meaning of the other conditions.
        column = dimension if _WORD.fullmatch(dimension) else f"({_sql(dimension)})"
        if isinstance(value, (list, tuple)):
            if value:
                conditions.append(f"{column} in ({', '.join(map(_literal, value))})")
        elif isinstance(value, dict):
            conditions.append(_condition_sql(column, dimension, value))
        elif value is not None:
            conditions.append(f"{column} = {_literal(value)}")
    date_column = spec.get("date_column") or (date_columns or {}).get(spec.get("table"))
    if truthy(spec.get("date_range")) and date_column:
        date_range = spec["date_range"]
        if not isinstance(date_range, (list, tuple)) or len(date_range) < 2 or not all(isinstance(date, str) and _DATE.fullmatch(date) for date in date_range[:2]):
            fail('date_range must be ["YYYY-MM-DD", "YYYY-MM-DD"]')
        start, end = date_range[:2]
        conditions.append(f"cast({text(date_column)} as date) between date '{start}' and date '{end}'")
    return f"where {' and '.join(conditions)}" if conditions else ""


# time="month" with table (`date_granularity` of a table-mode query): the date column of the table, truncated.
# The column of the periods is always named "date" (answer contract 2), whatever the date column of the table: so
# no dimension, attribute or measure alias may take that name (`check_date_name`). The grain is one of a fixed list:
# it is written in the SQL.
_GRANULARITIES = ["day", "week", "month", "quarter", "year"]


def _time_column(spec: dict, date_columns: dict[str, str] | None = None) -> dict[str, str] | None:
    granularity = spec.get("date_granularity")
    if granularity is None:
        return None
    if granularity not in _GRANULARITIES:
        fail(f"date_granularity must be one of {', '.join(_GRANULARITIES)}")
    column = spec.get("date_column") or (date_columns or {}).get(spec.get("table"))
    if not truthy(column):
        fail(f"A time series needs the date column of {text(spec.get('table'))}: date-column on the component or on its <source-table>")
    column = text(column)
    return {"expression": f"date_trunc('{granularity}', {column})", "name": DATE}


# bins: { amount: 50 } (a histogram): the dimension named is grouped by bins of this width, `floor(amount / 50) * 50`,
# its value in a row being the start of its bin. One dimension of the query, and a number above 0: anything else is
# refused. (A tiny width makes millions of groups: the `limit` of the query, capped by the Host, bounds the answer.)
def _validate_bins(bins: Any, dimensions: Any) -> dict | None:
    """`bins` of a query (`{dimension: width}`), checked against its `dimensions`: None when there is none. Raises
    `QueryError` otherwise (`checkBins` of src/connectors/sql_compiler.js)."""
    if bins is None:
        return None
    entries = list(bins.items()) if isinstance(bins, dict) else []
    dimension, width = entries[0] if entries else (None, None)
    if len(entries) != 1 or dimension not in (dimensions or []) or not is_number(width) or not math.isfinite(width) or not width > 0:
        fail("bins must be { dimension: width }: one dimension of the query, and a number above 0")
    return {dimension: width}


def _order_clause(spec: dict, fallback: str | None = None) -> str:
    expression = _sql(spec.get("sort_by") or fallback or "")
    return f"{expression} {'asc' if truthy(spec.get('sort_ascending')) else 'desc'} nulls last" if expression else ""


# How the expressions of a query are checked against `tables`: "words" (no dependency), or "ast", the words and
# then the syntax tree (sqlglot, see _syntax_tree.py).
CHECKS = ("words", "ast")


def _check_option(check: str) -> None:
    if check not in CHECKS:
        raise ValueError(f'check must be "words" or "ast", not {check!r}')


# Options:
# - date_columns: { table: column } used to apply `spec["date_range"]` and `spec["date_granularity"]`
# - tables: { table: [columns] } when given, the spec is validated in strict mode
#   (see `check_table_spec`) before any SQL is produced.
# - check: "ast" adds the check on the syntax tree to the word check (needs tables and sqlglot)
# - dialect: the SQL dialect to write, "duckdb" by default (another one needs sqlglot)
def compile_sql(
    spec: dict,
    *,
    tables: dict[str, list[str]] | None = None,
    date_columns: dict[str, str] | None = None,
    check: str = "words",
    dialect: str = "duckdb",
) -> str:
    """The SQL of a table-mode query, DuckDB by default. Raises `QueryError` when the query is refused.

    Give `tables` (`{"sales": ["date", "region", "revenue"]}`) for a query that comes from a page: the table
    and every word of every expression must then be known. Without it nothing is checked: the query must
    come from your own code. `date_columns` (`{"sales": "date"}`) names the column `date_range` and
    `date_granularity` apply to; the periods of a time series are in the column `date`.

    It returns the SQL text alone: the columns of its answer are `columns_for(spec)` (`bi_components.answer`), read
    from the same query, so the two cannot disagree.

    With sqlglot (`pip install "bi-components[sqlglot]"`): `check="ast"` also checks each expression on its
    syntax tree, and the whole statement once written; `dialect="snowflake"` (any dialect of sqlglot) writes
    the statement for that database. The expressions are always read as DuckDB SQL.
    """
    _check_option(check)
    if check == "ast" and tables is None:
        raise ValueError('check="ast" needs tables: the columns an expression may use')
    if dialect != "duckdb" or check == "ast":
        from ._syntax_tree import _sqlglot
        _sqlglot()  # a missing sqlglot is said before the query is read, whatever the query
    if not isinstance(spec, dict) or spec.get("mode") != "table" or not truthy(spec.get("table")):
        fail('compileSQL only accepts a QuerySpec with mode "table"')
    if not isinstance(spec["table"], str):  # the JavaScript writes String(table): ["sales"] reads as sales
        fail(f"Invalid table: {text(spec['table'])[:50]}")
    _check_date_name(spec)
    if tables is not None:  # an empty dict is a list of tables too: it allows none
        check_table_spec(spec, tables, check=check)
    sql = _compile(spec, date_columns)
    if dialect == "duckdb" and check == "words":
        return sql
    from ._syntax_tree import _check_statement
    return _check_statement(sql, table=spec["table"] if check == "ast" else None, dialect=dialect)


def _compile(spec: dict, date_columns: dict[str, str] | None) -> str:
    limit = None if spec.get("limit") is None else parse_int(spec["limit"])
    if spec.get("limit") is not None and not (limit is not None and limit > 0):
        fail("limit must be a positive integer")
    where = _where_clause(spec, date_columns)
    measures = _list(spec, "measures")
    by = _list(spec, "dimensions")
    time = _time_column(spec, date_columns)
    bins = _validate_bins(spec.get("bins"), by)

    if truthy(spec.get("breakdown")):
        if bins:
            fail("bins and breakdown cannot be used together")
        return _compile_breakdown(spec, where, limit, time)

    columns = [*by, *_list(spec, "attributes")]

    # A dimension cut into bins: the start of the bin of each row
    def binned(column):
        if bins and column in bins:
            return f"floor(({_sql(column)}) / {_literal(bins[column])}) * {_literal(bins[column])}"
        return _sql(column)
    aggregated = any(_is_aggregate(measure) for measure in measures)

    def select_measure(measure):
        return f"({_sql(measure)}) / nullif(sum({_sql(measure)}) over (), 0)" if truthy(spec.get("normalized")) and _is_aggregate(measure) else _sql(measure)

    keys = [
        *([f"{time['expression']} as {_alias(time['name'])}"] if time else []),
        *(f"{binned(column)} as {_alias(column)}" for column in columns),
    ]
    selected = [*keys, *(f"{select_measure(measure)} as {_alias(measure)}" for measure in measures)]

    group_by = ""
    if aggregated:
        group_by = f"group by {', '.join(str(i + 1) for i in range(len(keys)))}" if keys else ""
    elif selected and (_is_aggregate(spec.get("sort_by")) or not measures):
        # No aggregated measure: distinct rows (optionally sorted by an aggregate)
        group_by = f"group by {', '.join(str(i + 1) for i in range(len(selected)))}"

    # A time series goes from the first period to the last, unless it is sorted otherwise. Bins come in their order.
    if bins:
        order = f"{binned(next(iter(bins)))} asc nulls last"
    else:
        order = f"{time['expression']} asc nulls last" if time and not truthy(spec.get("sort_by")) else _order_clause(spec)
    return "\n".join(filter(None, [
        f"select {', '.join(selected) if selected else '*'}",
        f"from {spec['table']}",
        where,
        group_by,
        f"order by {order}" if order else "",
        f"limit {limit}" if limit else "",
    ]))


# One row per (dimensions, breakdown) tuple, restricted to the top breakdown values (chosen on the first
# measure) and to the first `limit` tuples of dimensions. Every dimension, attribute and measure is kept: a
# chart sends one dimension and one measure, a pivot table may send more. The components pivot the result.
# With a time series, the periods take the place of the dimensions.
def _compile_breakdown(spec: dict, where: str, limit: int | None, time: dict[str, str] | None = None) -> str:
    dimensions = _list(spec, "dimensions")
    measures = _list(spec, "measures")
    if not (time or (dimensions and truthy(dimensions[0]))) or not measures or not truthy(measures[0]):
        fail("A breakdown needs one dimension (by) and one measure")
    keys = [time] if time else [{"expression": _sql(name), "name": name} for name in [*dimensions, *_list(spec, "attributes")]]
    expressions = [key["expression"] for key in keys]
    ordered = {**spec, "sort_ascending": True} if time and not truthy(spec.get("sort_by")) else spec
    first = _sql(measures[0])
    breakdown = _sql(spec["breakdown"])
    breakdown_limit = parse_int(spec.get("breakdown_limit")) or 6
    partition = ", ".join(expressions)

    def measure(text):
        return f"({_sql(text)}) / nullif(sum({_sql(text)}) over (partition by {partition}), 0)" if truthy(spec.get("normalized")) else _sql(text)

    # The first key, measure, ... keep their names of one dimension and one measure: k, d, m; then k2, d2, m2...
    def nth(letter, i):
        return f"{letter}{i + 1}" if i else letter

    def numbers(count):
        return ", ".join(str(i + 1) for i in range(count))

    table = spec["table"]
    by_keys = ", ".join(f"{expression} as {nth('k', i)}" for i, expression in enumerate(expressions))
    group_keys = ", ".join(f"{expression} as {nth('d', i)}" for i, expression in enumerate(expressions))
    group_measures = ", ".join(f"{measure(text)} as {nth('m', i)}" for i, text in enumerate(measures))
    selected_keys = ", ".join(f"g.{nth('d', i)} as {_alias(key['name'])}" for i, key in enumerate(keys))
    selected_measures = ", ".join(f"g.{nth('m', i)} as {_alias(text)}" for i, text in enumerate(measures))
    join = " and ".join(f"g.{nth('d', i)} is not distinct from __by__.{nth('k', i)}" for i in range(len(keys)))
    return "\n".join([
        "with",
        f"__by__ as (select {by_keys}, row_number() over (order by {_order_clause(ordered, expressions[0])}) as rn from {table} {where} group by {numbers(len(keys))}),",
        f"__breakdown__ as (select {breakdown} as k from {table} {where} group by 1 order by {first} desc nulls last limit {breakdown_limit}),",
        f"__groups__ as (select {group_keys}, {breakdown} as b, {group_measures} from {table} {where} group by {numbers(len(keys) + 1)})",
        f"select {selected_keys}, g.b as {_alias(spec['breakdown'])}, {selected_measures}",
        f"from __groups__ g join __by__ on {join}",
        f"where g.b in (select k from __breakdown__){f' and __by__.rn <= {limit}' if limit else ''}",
        "order by __by__.rn, g.b",
    ])


_STRING = pattern(r"'(?:[^']|'')*'")
_FILTER_WORD = pattern(r"[A-Za-z_]\w*(?!\w*\s*\()")


# Global filters are shared by every component of a page, whatever its table.
# Keeps the filters this table can answer: those whose columns all exist in the table.
def _applicable_filters(filters: dict[str, Any] | None, columns: list[str]) -> dict[str, Any]:
    """The filters of a page that a table can answer: those whose expression names only `columns` of the table (and
    SQL keywords), the others left out. `{"country": ["France"], "region": [...]}` on a table without `region` keeps
    `country`. The filters of a page are shared by every component, whatever its table."""
    known = {column.lower() for column in columns}
    applicable = {}
    for dimension, value in (filters or {}).items():
        # Words of the expression, without string literals and function names. SQL keywords and type
        # names (cast(created_at as date), extract(year from date)) are not columns.
        words = [word.lower() for word in _FILTER_WORD.findall(_STRING.sub(" 0 ", dimension))]
        columns_used = [word for word in words if word in known]
        if columns_used and all(word in known or word in SAFE_WORDS or word == "from" for word in words):
            applicable[dimension] = value
    return applicable


# ---------------------------------------------------------------------------
# Strict mode: used by a server running SQL on behalf of an untrusted page.
# Every identifier of every expression must be a known column or a safe keyword,
# which rules out sub-queries, table functions (read_csv, ...), attach, pragma, etc.
# ---------------------------------------------------------------------------

# Three lists, one allow-list: the word check takes their union, the syntax-tree check (_syntax_tree.py) reads
# each one in its place: a function where a call is, a type in a cast, the rest is syntax it reads by itself.
SAFE_FUNCTIONS = frozenset("""
  sum avg min max count median mode any_value first last
  round floor ceil ceiling abs sign sqrt power pow ln log greatest least coalesce nullif ifnull
  date_trunc date_part datepart strftime year month day week quarter hour minute dayofweek
  lower upper trim ltrim rtrim length concat substr substring replace left right
""".split())
SAFE_TYPES = frozenset("date timestamp varchar text integer int bigint double float decimal numeric boolean interval".split())
SAFE_KEYWORDS = frozenset("""
  distinct cast try_cast as case when then else end and or not is null in between like ilike true false extract
""".split())
SAFE_WORDS = SAFE_FUNCTIONS | SAFE_TYPES | SAFE_KEYWORDS

_IDENTIFIER = pattern(r"[A-Za-z_]\w*")
# A word, in strict mode: letters of any alphabet (every character that is neither ASCII nor a space), since DuckDB
# takes them in a name. With ASCII letters only, a column whose whole name is in another alphabet was never looked at.
_WORD_OF_ANY_ALPHABET = re.compile(f"(?:[A-Za-z_]|[^\\x00-\\x7f{SPACE}])(?:\\w|[^\\x00-\\x7f{SPACE}])*", re.ASCII)
# What an expression never holds outside its string literals. Quotes, `;`, comments and `\` (statements, and
# text the checks below would not read as the engine does). `$`: in DuckDB $$...$$ is a string too, so
# $$'$$ || (select ...) || $$'$$ would hide a sub-query between what looks like two quotes. U+200B and U+2060:
# invisible characters DuckDB reads as a space and `\s` does not, so read_csv\u200b('x') would not look like a call.
_FORBIDDEN_CHARACTERS = pattern(r"""['"`;$\\\u200b\u2060]|--|/\*""")
# "(from sales)" is a whole sub-query in DuckDB (select * from sales): `from` never comes first after a parenthesis.
_OPENS_GROUP = pattern(r"\(\s*\Z")
_CALLED = pattern(r"\s*\(")


def _without_strings(expression: Any) -> str:
    """The first checks of an expression, the same in both modes. Returns its SQL without the string literals."""
    if not isinstance(expression, str) or is_blank(expression) or length(expression) > 500:
        fail("Invalid expression")
    # A trailing alias ("sum(ca) as ca") only ever becomes a quoted column name: the SQL part is what is checked.
    # A string becomes 0, a value: substring('abc' from 2) still has a value between the parenthesis and `from`.
    without_strings = _STRING.sub(" 0 ", _sql(expression))
    if _FORBIDDEN_CHARACTERS.search(without_strings):
        fail(f"Forbidden characters in expression: {expression}")
    depth = 0
    for char in without_strings:
        depth += 1 if char == "(" else -1 if char == ")" else 0
        if depth < 0:
            break
    if depth != 0:
        fail(f"Forbidden unbalanced parentheses in expression: {expression}")
    return without_strings


def check_expression(expression: str, columns: list[str] | tuple[str, ...] | None = None, *, check: str = "words") -> str:
    """One SQL expression, and nothing else. Returns it, or raises `QueryError`.

    - `columns`: the columns of the table. Every word of the expression must be one of them or a safe keyword or
      function (strict: for a server that runs it as SQL without checking it itself). None: the obvious checks only,
      without a list of columns: no statement, sub-query, comment or unsafe function, any other word taken as a
      column the engine knows or refuses (what `sanitize_spec` does to a table-mode query).
    - `check="ast"` checks it on its syntax tree too, after its words (sqlglot: see _syntax_tree.py). Needs `columns`."""
    _check_option(check)
    if columns is None:
        if check == "ast":
            raise TypeError('check="ast" needs the columns of the table')
        _check_words(expression)
        return expression
    _validate_words(expression, columns)
    if check == "ast":
        from ._syntax_tree import validate_expression_tree
        validate_expression_tree(expression, columns)
    return expression


def _validate_words(expression: str, columns: list[str] | tuple[str, ...]) -> None:
    without_strings = _without_strings(expression)
    known = {column.lower() for column in columns}
    for match in _WORD_OF_ANY_ALPHABET.finditer(without_strings):
        word = match[0].lower()
        # `from` is only accepted inside a call: extract(year from date), substring(x from 2)
        before = without_strings[:match.start()]
        in_call = before.count("(") > before.count(")")
        from_in_call = word == "from" and in_call and not _OPENS_GROUP.search(before)
        if (not from_in_call) if word == "from" else (word not in known and word not in SAFE_WORDS):
            fail(f'Unknown column or forbidden keyword "{match[0]}" in expression: {expression}')


# Obvious checks, without a list of columns: what `sanitize_spec` does to a table-mode query.
# Each expression stays one expression over the columns of the table: no statement, no sub-query, no
# comment, no call to a function outside SAFE_WORDS. Any other word is taken as the name of a column, which
# the engine knows, or refuses.
FORBIDDEN_WORDS = frozenset("""
  select from where union intersect except join with values returning
  table pivot unpivot show describe summarize
  insert update delete merge drop create alter truncate rename replace
  attach detach copy export import pragma install load call set reset use
  execute exec prepare deallocate grant revoke vacuum checkpoint begin commit rollback
  current_user session_user user current_role current_catalog current_schema system_user
""".split())
# The second line: in DuckDB each starts a sub-query with no `select`, as (pivot other_table using max(secret)).
# All six are reserved words there: none can be the name of a column in an expression.
# `replace` is also a string function: allowed when it is called, as replace(name, 'a', 'b')
SAFE_CALLS = frozenset(["replace"])


def _check_words(expression: str) -> None:
    """One SQL expression, with no statement, sub-query, comment or unsafe function. Its words are not
    checked against a list of columns (`check_expression` without `columns`)."""
    without_strings = _without_strings(expression)
    for match in _IDENTIFIER.finditer(without_strings):
        word = match[0].lower()
        before = without_strings[:match.start()]
        in_call = before.count("(") > before.count(")")
        called = _CALLED.match(without_strings, match.end()) is not None
        if word == "from" and in_call and not _OPENS_GROUP.search(before):
            continue  # extract(year from date), substring(x from 2); a sub-query is refused by its `select`, or by `from` coming first
        if word in FORBIDDEN_WORDS and not (called and word in SAFE_CALLS):
            fail(f'Forbidden keyword "{match[0]}" in expression: {expression}')
        if called and word not in SAFE_WORDS:
            fail(f'Forbidden function "{match[0]}" in expression: {expression}')


_TABLE_NAME = pattern(r"[A-Za-z_]\w*(?:\.[A-Za-z_]\w*){0,2}")


def _table_expressions(spec: dict) -> list:
    return [
        *_list(spec, "measures"),
        *_list(spec, "dimensions"),
        *_list(spec, "attributes"),
        *_filters(spec),
        *(value for value in (spec.get("breakdown"), spec.get("sort_by"), spec.get("date_column")) if truthy(value)),
    ]


def check_table_spec(spec: dict, tables: dict[str, list[str]] | None = None, *, check: str = "words") -> dict:
    """A table-mode query (`{"mode": "table", "table", "measures", ...}`), checked. Returns it, or raises `QueryError`.

    - `tables`: `{table: [columns]}`. Strict: the table and every word of every expression must be known, for a
      server whose engine runs these expressions as SQL without checking them itself. None: the obvious checks only,
      a plain table name (`sales`, `schema.sales`) and one expression each (`check_expression` without columns):
      which table and which columns exist, and who may read them, is for the engine to say.
    - `check="ast"`: each expression is checked on its syntax tree too (see `check_expression`). Needs `tables`."""
    _check_option(check)
    _check_date_name(spec)
    if tables is None:
        if check == "ast":
            raise TypeError('check="ast" needs the tables and their columns')
        table = spec.get("table")
        if not isinstance(table, str) or not _TABLE_NAME.fullmatch(table):
            fail(f"Invalid table: {text(table, 'table' not in spec)[:50]}")
        if truthy(spec.get("where")):
            fail('Raw "where" clauses are not allowed')
        for expression in _table_expressions(spec):
            _check_words(expression)
        return spec
    table = spec.get("table")
    columns = tables.get(table) if isinstance(table, str) else None
    if columns is None:
        fail(f"Unknown table: {text(table, 'table' not in spec)}")
    if truthy(spec.get("where")):
        fail('Raw "where" clauses are not allowed in strict mode')
    for expression in _table_expressions(spec):
        check_expression(expression, columns, check=check)
    return spec
