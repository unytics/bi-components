"""The check of SQL expressions on their syntax tree, and the SQL in the dialect of another database, with sqlglot.

    pip install "bi-components[sqlglot]"

    compile_sql(spec, tables=TABLES, check="ast")                      # DuckDB SQL, checked on the tree
    compile_sql(spec, tables=TABLES, check="ast", dialect="snowflake")  # the same query, in Snowflake SQL

The word check of sql.py reads an expression as a list of words: each must be a column or a safe word. This
one reads it as the engine does, as a tree, and allows only what it knows, wherever it stands:

- a column of the table the query reads, with no table before it (`revenue`, `"revenue"`; not `other.revenue`);
- literals: numbers, strings, `true`, `false`, `null`, `date '2026-01-01'`, `interval 1 day`;
- operators: arithmetic, comparisons, `and`, `or`, `not`, `is`, `in (...)`, `between`, `like`, `||`, `case`;
- a cast to one of `SAFE_TYPES`, and a call to one of `SAFE_FUNCTIONS` (sql.py: the same lists as the word check).

Anything else is refused, however it is spelled or nested: a sub-query, a statement, a table function
(read_csv, glob, query_table), a lambda, a parameter, a comment, an index, a window, an unknown function.

`compile_sql` runs this check after the word check, never instead of it: a query must pass both. The two read
the text differently, and an expression one of them reads wrong is refused by the other.

sqlglot is imported on the first call: the rest of the package does not need it.
"""

from __future__ import annotations

import re
import unicodedata
from functools import lru_cache
from typing import Any, Iterable

from ._js import fail, is_blank, length
from .sql import SAFE_FUNCTIONS, SAFE_TYPES, split_alias

__all__ = ["validate_expression_tree", "check_statement", "INSTALL"]

INSTALL = 'pip install "bi-components[sqlglot]"'


def _sqlglot():
    try:
        import sqlglot
    except ImportError:
        raise ImportError(f'check="ast" and dialect= need sqlglot, which is not installed: {INSTALL}') from None
    return sqlglot


# The units of extract(year from date), date_trunc('month', date) and interval 1 day: sqlglot reads them as words
_UNITS = frozenset("""
  year quarter month week day hour minute second millisecond microsecond
  dayofweek dow isodow dayofyear doy isoyear yearweek epoch decade century millennium
""".split())


@lru_cache(maxsize=None)
def _allowed() -> tuple[frozenset, frozenset, frozenset]:
    """What sqlglot makes of the safe lists: the classes of the functions, the types of a cast, the operators.

    sqlglot reads a known function as its own class (sum -> Sum, ifnull -> Coalesce, strftime -> TimeToStr), and
    an unknown one as Anonymous. Each safe function is parsed with a few shapes of arguments, and the classes
    it gives are the allowed ones: the allow-list is written once, in sql.py, by its names."""
    sqlglot = _sqlglot()
    exp = sqlglot.exp
    functions = set()
    for name in SAFE_FUNCTIONS:
        for arguments in ("x", "x, 1", "'month', x", "x, 'a', 'b'", "distinct x", "*"):
            try:
                tree = sqlglot.parse_one(f"{name}({arguments})", read="duckdb")
            except sqlglot.errors.ParseError:
                continue
            functions.update(type(node) for node in tree.walk() if not isinstance(node, _basic_nodes(exp)))
    functions.discard(exp.Anonymous)  # an unknown function: allowed by its name only (see _check_node)
    types = set()
    for name in SAFE_TYPES:
        types.add(sqlglot.parse_one(f"cast(x as {name})", read="duckdb").to.this)
    operators = frozenset([
        exp.Paren, exp.Neg, exp.Not, exp.And, exp.Or,
        exp.Add, exp.Sub, exp.Mul, exp.Div, exp.Mod,
        exp.EQ, exp.NEQ, exp.GT, exp.GTE, exp.LT, exp.LTE,
        exp.Is, exp.In, exp.Between, exp.Like, exp.ILike, exp.DPipe,
        exp.Case, exp.Cast, exp.TryCast, exp.DataType, exp.DataTypeParam, exp.Interval, exp.Distinct,
        exp.Extract,
    ])
    return frozenset(functions), frozenset(types), operators


def _basic_nodes(exp) -> tuple:
    return (exp.Column, exp.Identifier, exp.Literal, exp.Star, exp.Var, exp.Distinct, exp.Null, exp.Boolean)


# What sqlglot and DuckDB may not read the same way, so that the tree sqlglot checks would not be the query
# DuckDB runs: refused before parsing, outside string literals.
# - control and format characters (U+200B, U+FEFF, U+2028...): sqlglot takes some as spaces, DuckDB as letters,
#   and letters that sqlglot reads as ASCII ones (see _differs);
# - `(from x)` with `from` first in a parenthesis: DuckDB reads a sub-query (`from x` is `select * from x`),
#   sqlglot reads trim(from x) as trim(x).
_STRING = re.compile(r"'(?:[^']|'')*'")
_FROM_FIRST = re.compile(r"\(\s*from\b", re.IGNORECASE)


def _differs(char: str) -> bool:
    if char.isascii():
        return False
    if unicodedata.category(char) in ("Cc", "Cf", "Zl", "Zp"):
        return True
    # A letter whose capital or small form is ASCII: sqlglot reads ſum(x) as sum(x) (it compares names in
    # capitals, and "ſ".upper() is "S"); DuckDB reads an unknown function. The same for ı, K (Kelvin), ﬀ...
    return char.upper().isascii() or char.lower().isascii()


def _read_alike(sql: str, expression: str) -> None:
    outside = _STRING.sub(" 0 ", sql)
    if any(_differs(char) for char in outside):
        fail(f"Forbidden characters in expression: {expression}")
    if _FROM_FIRST.search(outside):
        fail(f'Forbidden keyword "from" in expression: {expression}')


def _what(node, exp) -> str:
    """The name of a construct, for the author of the dashboard."""
    if isinstance(node, (exp.Query, exp.Subquery)):
        return "Sub-queries are not allowed"
    if isinstance(node, exp.Alias):
        return 'An alias is only allowed at the end, as in "sum(revenue) as total"'
    if isinstance(node, exp.Star):
        return '"*" is only allowed in count(*)'
    if isinstance(node, exp.Lambda):
        return "Lambdas are not allowed"
    if isinstance(node, (exp.Placeholder, exp.Parameter)):
        return "Parameters are not allowed"
    if isinstance(node, exp.Window):
        return "Window functions (over) are not allowed"
    if isinstance(node, (exp.Bracket, exp.Array, exp.Struct, exp.Dot)):
        return "Lists, structs and indexes are not allowed"
    if isinstance(node, (exp.RawString, exp.ByteString, exp.HexString, exp.BitString, exp.National)):
        return "Only plain strings in single quotes are allowed"
    if isinstance(node, (exp.JSONExtract, exp.JSONExtractScalar)):
        return "JSON operators (->, ->>) are not allowed"
    if isinstance(node, exp.Func):
        return f'Forbidden function "{node.sql_name().lower()}"'
    if isinstance(node, (exp.Binary, exp.Unary)):
        return f'Forbidden operator "{node.key}"'
    return f'Forbidden syntax "{node.key}"'



def _check_node(node, known: set[str], expression: str, exp) -> None:
    functions, types, operators = _allowed()
    if node.comments:
        fail(f"Comments are not allowed in expression: {expression}")
    if isinstance(node, exp.Column):
        if node.table or node.args.get("db") or node.args.get("catalog"):
            fail(f'Only the columns of the table are allowed, not "{node.sql(dialect="duckdb")}", in expression: {expression}')
        if isinstance(node.this, exp.Star):
            fail(f'"*" is only allowed in count(*), in expression: {expression}')
        if node.name.lower() not in known:
            fail(f'Unknown column "{node.name}" in expression: {expression}')
        return
    if isinstance(node, exp.Identifier):  # the name of a column, read with it
        if not isinstance(node.parent, exp.Column):
            fail(f'Unknown column "{node.name}" in expression: {expression}')
        return
    if isinstance(node, (exp.Literal, exp.Null, exp.Boolean)):
        return
    if isinstance(node, exp.Star):
        if not isinstance(node.parent, exp.Count):
            fail(f'"*" is only allowed in count(*), in expression: {expression}')
        return
    if isinstance(node, exp.Var):  # a unit: extract(year from date), date_trunc('month', date), interval 1 day
        if node.name.lower() not in _UNITS:
            fail(f'Unknown column or forbidden keyword "{node.name}" in expression: {expression}')
        return
    if isinstance(node, exp.If):  # a branch of a case (if(...) itself is not on the list)
        if not isinstance(node.parent, exp.Case):
            fail(f'Forbidden function "if" in expression: {expression}')
        return
    if isinstance(node, exp.DataType):
        if node.this not in types:
            fail(f'Forbidden type "{node.sql(dialect="duckdb")}" in expression: {expression}')
        return
    if isinstance(node, exp.Anonymous):  # a function sqlglot does not know: allowed by its name
        if not (node.name.isascii() and node.name.lower() in SAFE_FUNCTIONS):
            fail(f'Forbidden function "{node.name}" in expression: {expression}')
        return
    if type(node) in operators or type(node) in functions:
        return
    fail(f"{_what(node, exp)} in expression: {expression}")


def validate_expression_tree(expression: Any, columns: Iterable[str] = ()) -> str:
    """One SQL expression over `columns`, checked on its syntax tree. Returns it, or raises `QueryError`.

    The expression is read as DuckDB SQL. A trailing alias (`sum(revenue) as total`) is allowed, as in the word
    check: it only ever becomes the quoted name of a result column."""
    sqlglot = _sqlglot()
    exp = sqlglot.exp
    if not isinstance(expression, str) or is_blank(expression) or length(expression) > 500:
        fail("Invalid expression")
    sql = split_alias(expression)["expression"]
    _read_alike(sql, expression)
    try:
        trees = [tree for tree in sqlglot.parse(sql, read="duckdb") if tree is not None]
    except (sqlglot.errors.ParseError, sqlglot.errors.TokenError):
        fail(f"Invalid SQL in expression: {expression}")
    if len(trees) != 1:
        fail(f"One expression only, with no statement, in expression: {expression}")
    known = {column.lower() for column in columns}
    for node in trees[0].walk():
        _check_node(node, known, expression, exp)
    return expression


# The names the compiler gives the parts of a breakdown query (sql.py, _compile_breakdown)
_COMPILER_TABLES = frozenset(["__by__", "__breakdown__", "__groups__"])


def check_statement(sql: str, *, table: str | None = None, dialect: str = "duckdb") -> str:
    """A statement written by `compile_sql`, read again as a whole, and written in `dialect`.

    With `table`, the statement must be one query, with no comment, that reads that table only (and the parts
    of a breakdown): a second net under the checks of each expression. For `dialect="duckdb"` the SQL is
    returned as it is; for another one, as sqlglot writes it from the tree it read."""
    sqlglot = _sqlglot()
    exp = sqlglot.exp
    try:
        trees = [tree for tree in sqlglot.parse(sql, read="duckdb") if tree is not None]
    except (sqlglot.errors.ParseError, sqlglot.errors.TokenError):
        # Seen with an alias where the compiler writes the expression whole: date_column "date as x" in a cast
        fail("The SQL of this query cannot be read: check its expressions (an alias is only allowed on a measure or a dimension)")
    if len(trees) != 1 or not isinstance(trees[0], exp.Select):
        fail("The SQL of this query is not one query")
    tree = trees[0]
    if table is not None:
        allowed = {table.lower(), *_COMPILER_TABLES}
        for node in tree.walk():
            if node.comments:
                fail("Comments are not allowed")
            if isinstance(node, exp.Table):
                name = ".".join(part.name for part in node.parts).lower()
                if name not in allowed:
                    fail(f"Unknown table: {name}")
    if dialect == "duckdb":
        return sql
    try:
        return tree.sql(dialect=dialect, unsupported_level=sqlglot.ErrorLevel.RAISE)
    except sqlglot.errors.UnsupportedError as error:
        fail(f"This query cannot be written in {dialect}: {error}")
