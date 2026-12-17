"""Views written by a model, checked and run by your server: `<source-view>` in a sandboxed dashboard.

    from bi_components.views import ViewRegistry, extract_views

    registry = ViewRegistry({"orders": ["date", "country", "revenue"]}, secret=os.environ["BIC_VIEWS_SECRET"])
    # or ViewRegistry.for_duckdb(connection, tables, secret=...): the columns of each view, from DuckDB
    html, views = extract_views(dashboard_html)   # the <source-view> elements, taken out of the dashboard
    token = registry.register(views)              # checked (sqlglot), then signed: nothing runs yet
    engine = registry.engine(measures_engine, connection)   # a ViewsEngine
    engine.query({"mode": "table", "table": "top_stores", "dimensions": ["store"]}, rights=rights, options={"views": token})

A model writes `<source-view name="top_stores" date-column="date">select ...</source-view>` in its dashboard.
The server takes the view out before the dashboard is shown, checks its SQL, and keeps it for that dashboard.
The frame only ever sends `table="top_stores"` and SQL expressions, as for any table: it never sends the SQL of a
view, and a view it did not get from the server does not exist. For the components and the engine, a view is a
table; only this module knows where it comes from.

The checks, on the syntax tree read by sqlglot (`pip install "bi-components[sqlglot]"`), in the dialect of your
database: one `SELECT` (CTEs and `UNION` allowed, `WITH RECURSIVE` not), nothing that writes, the tables of the
allow-list only (a CTE is resolved by scope, so a CTE never hides a table), no table function (`read_csv(...)`,
`'file.csv'`), no qualified function (`db.schema.fn(...)`, a UDF), no function sqlglot does not know unless it is
in the list of safe functions, no function that reads files, the environment, a secret or calls a model. The SQL
that runs is the one sqlglot writes from the tree it checked, never the text of the model.

These checks are a first line. The barrier is the role your server runs the views with: read-only, on the tables
of the allow-list, without any external function, integration or UDF (see docs/reference/security-controls.md).

`ViewRegistry.register` gives a token: the checked views, signed with your secret (HMAC-SHA256). Your page sends
it with each batch; the engine reads the views back only when the signature is yours. Nothing is stored on the
server, so several instances answer the same dashboard (they share the secret).

`ViewRegistry.engine` answers the queries of a dashboard on DuckDB (a `ViewsEngine`): the table-mode queries on its views, the view as a
CTE of the query (`with top_stores as (<view>) select ...`), with the rights of the viewer applied to each table
the view reads (a right on no column of any table of the allow-list is refused: "Access denied"); every other query
goes to your engine. Its answers carry `columns` (`columns_for` of the query) and `meta.certified: false`: the components
show them as exploratory. Materializing views on a warehouse (Snowflake, BigQuery, Postgres) is planned.
"""

from __future__ import annotations

import base64
import datetime
import hashlib
import hmac
import json
import re
from functools import lru_cache
from typing import Any, Callable, Iterable

from ._js import fail
from ._rights import Rights, checked_rights, rights_key
from .answer import columns_for
from .batch import _plain as _json_plain
from .contract import _is_capabilities_query
from .engine import Engine
from .errors import ViewError
from .spec import restrict_filters, sanitize_spec
from .sql import FORBIDDEN_WORDS, SAFE_FUNCTIONS, _applicable_filters, compile_sql

__all__ = ["extract_views", "ViewRegistry", "ViewsEngine"]

MAX_VIEWS = 8
MAX_VIEW_SQL = 20_000
MAX_TOKEN = 400_000
VIEW_NAME = re.compile(r"[A-Za-z_]\w{0,62}")
# The names the compiler gives the parts of a breakdown query (sql.py): a view may not take them
_COMPILER_NAMES = frozenset(["__by__", "__breakdown__", "__groups__"])

# The codes of the errors, for the validator and the correction loop of a model
VIEW_ERRORS = {
    "view-name": "the name of the view",
    "view-too-long": "the SQL is too long",
    "view-syntax": "the SQL cannot be read",
    "view-not-select": "not one SELECT",
    "view-table": "a table outside the allow-list",
    "view-table-function": "a table function",
    "view-function": "a function that is not allowed",
    "view-date-column": "the date column",
    "view-database": "refused by the database",
    "view-limit": "too many views",
    "view-token": "a token that is not the server's",
}


def _refuse(code: str, message: str):
    raise ViewError(code, message)


def _sqlglot():
    try:
        import sqlglot
        from sqlglot.optimizer.scope import traverse_scope
    except ImportError:
        raise ImportError('<source-view> in a sandbox needs sqlglot, which is not installed: pip install "bi-components[sqlglot]"') from None
    return sqlglot, traverse_scope


# Functions sqlglot does not know (Anonymous) that a view may call, besides the safe functions of the expressions
# (sql.py): window functions, dates, texts, the usual conditionals of the warehouses. Any other unknown function is
# refused: it may be a UDF, an external or remote function of the warehouse.
_SAFE_UNKNOWN = frozenset("""
  row_number rank dense_rank ntile lag lead first_value last_value nth_value percent_rank cume_dist
  date_diff datediff date_add dateadd date_sub datesub date_part datepart make_date last_day age epoch timestamp_diff
  dayname monthname weekofyear isodow dayofyear yearweek to_char to_date
  safe_divide div0 div0null iff if nvl nvl2 zeroifnull nullifzero decode
  split_part strpos instr position lpad rpad reverse repeat initcap starts_with ends_with contains
  regexp_replace regexp_extract regexp_matches regexp_like regexp_substr
  list_sum list_avg list_count array_length cardinality
  stddev stddev_pop stddev_samp variance var_pop var_samp string_agg listagg array_agg group_concat
  bool_and bool_or count_if countif sum_if sumif avg_if
  try_cast to_number to_decimal to_double
""".split()) | SAFE_FUNCTIONS

# Functions sqlglot knows that a view may not call: files, the environment and the session, secrets, models
_REFUSED_FUNCTION = re.compile(
    r"^(read_\w+|to_file|secret|current_(?!date$|time$|timestamp$|datetime$)\w+|session_user|ai_\w+|m_l_\w+|ml_\w+|predict|generate_(embedding|text|table|bool|int|double)|x_m_l_table)$",
    re.IGNORECASE,
)


def _names(tables: Any) -> set[str]:
    """The allow-list, as lower-case names: `{table: [columns]}` or a list of names."""
    if isinstance(tables, dict):
        tables = tables.keys()
    if isinstance(tables, str) or not isinstance(tables, Iterable):
        raise TypeError("tables is { table: [columns] }, or a list of table names: the tables a view may read")
    return {str(name).lower() for name in tables}


def _full_name(table) -> str:
    return ".".join(part.name for part in table.parts).lower()


def _check_view(sql: Any, *, tables: Any, dialect: str = "duckdb", name: str = "", max_length: int = MAX_VIEW_SQL) -> dict[str, Any]:
    """The SQL of a view, checked on its syntax tree. Returns `{"sql": the SQL to run, "tables": [what it reads]}`,
    the SQL written by sqlglot from the checked tree, without comments. Raises `ViewError`.

    - `tables`: the allow-list, `{table: [columns]}` or a list of names (`schema.table` when the view must
      write it so).
    - `dialect`: the dialect of your database, the one the model writes the view in (`capabilities.dialect`)."""
    sqlglot, traverse_scope = _sqlglot()
    exp = sqlglot.exp
    allowed = _names(tables)
    where = f'<source-view name="{name}">' if name else "The view"
    if not isinstance(sql, str) or not sql.strip():
        _refuse("view-syntax", f"{where} has no SQL: write one SELECT between <source-view> and </source-view>.")
    if len(sql) > max_length:
        _refuse("view-too-long", f"{where} is too long ({len(sql)} characters, at most {max_length}): aggregate in fewer steps.")
    try:
        trees = [tree for tree in sqlglot.parse(sql, read=dialect) if tree is not None]
    except (sqlglot.errors.ParseError, sqlglot.errors.TokenError) as error:
        first = str(error).splitlines()[0][:200]
        _refuse("view-syntax", f"{where}: the SQL cannot be read as {dialect} SQL ({first}).")
    if len(trees) != 1:
        _refuse("view-not-select", f"{where} holds {len(trees)} statements: write one SELECT, without ;.")
    tree = trees[0]
    if not isinstance(tree, exp.Query) or tree.find(exp.Into) or tree.find(exp.Lock):
        _refuse("view-not-select", f"{where} is not one SELECT: a view only reads (no INSERT, DELETE, UPDATE, CREATE, COPY, SET, SELECT INTO or FOR UPDATE).")
    for node in tree.walk():
        if isinstance(node, (exp.DML, exp.DDL, exp.Command, exp.Copy, exp.Set, exp.Pragma, exp.Transaction, exp.Commit, exp.Rollback)):
            _refuse("view-not-select", f"{where} is not one SELECT: a view only reads.")
        if isinstance(node, exp.With) and node.args.get("recursive"):
            _refuse("view-not-select", f"{where}: WITH RECURSIVE is not allowed in a view.")
    try:
        scopes = list(traverse_scope(tree))
    except Exception as error:  # noqa: BLE001 - sqlglot cannot resolve the names of this query
        _refuse("view-syntax", f"{where}: its tables cannot be resolved ({str(error)[:200]}).")
    read: set[str] = set()
    for scope in scopes:
        for table in scope.tables:
            if not isinstance(table.this, exp.Identifier):
                function = table.this.sql(dialect=dialect)[:80] if table.this is not None else ""
                _refuse("view-table-function", f"{where} reads {function}: a view reads the tables of the database only, no table function.")
            if not table.args.get("db") and table.name in scope.cte_sources:
                continue  # a CTE of this query, in this scope
            full = _full_name(table)
            if full not in allowed:
                listed = ", ".join(sorted(allowed)) or "none"
                _refuse("view-table", f"{where} reads {full}, which a view may not read. The tables it may read: {listed}.")
            read.add(full)
    for scope in scopes:
        for cte in scope.ctes:
            if cte.alias.lower() in allowed:
                _refuse("view-name", f'{where}: the CTE "{cte.alias}" has the name of a table. Give it another name.')
    for node in tree.walk():
        if isinstance(node, exp.Dot) and isinstance(node.expression, exp.Func):
            _refuse("view-function", f"{where} calls {node.sql(dialect=dialect)[:80]}: a qualified function (a UDF, an external function) is not allowed in a view.")
        if isinstance(node, exp.Anonymous):
            if str(node.name).lower() not in _SAFE_UNKNOWN or "$" in str(node.name):
                _refuse("view-function", f'{where} calls {node.name}(): it is not a function a view may call (an unknown function may be a UDF or an external function). Use standard SQL functions.')
        elif isinstance(node, exp.Func):
            if any(_REFUSED_FUNCTION.match(sql_name) for sql_name in type(node).sql_names()):
                _refuse("view-function", f"{where} calls {type(node).sql_names()[0].lower()}(): a view may not call it.")
    written = tree.sql(dialect=dialect, comments=False)
    return {"sql": written, "tables": sorted(read)}


# ---------------------------------------------------------------------------
# <source-view> in the HTML of a dashboard
# ---------------------------------------------------------------------------

_COMMENT = re.compile(r"<!--[\s\S]*?(?:-->|\Z)")
_VIEW = re.compile(r"<source-view(?=[\s/>])([^>]*)>([\s\S]*?)(?:</source-view\s*>|\Z)", re.IGNORECASE)
_ATTRIBUTE = re.compile(r"""([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?""")
_ENTITIES = {"amp": "&", "lt": "<", "gt": ">", "quot": '"', "apos": "'", "nbsp": " "}
_ENTITY = re.compile(r"&(#\d+|#x[0-9a-fA-F]+|[A-Za-z]+);")


def _decode(text: str) -> str:
    def one(match: re.Match) -> str:
        code = match[1]
        try:
            if code.startswith("#x") or code.startswith("#X"):
                return chr(int(code[2:], 16))
            if code.startswith("#"):
                return chr(int(code[1:]))
        except (ValueError, OverflowError):
            return match[0]
        return _ENTITIES.get(code.lower(), match[0])
    return _ENTITY.sub(one, text)


def extract_views(html: Any) -> tuple[str, list[dict[str, Any]]]:
    """`(html without its views, [{"name", "sql", "date_column", "line"}])`: the `<source-view>` elements of a
    dashboard, in the order of the document, and the dashboard without them, for the frame. A view in an HTML
    comment is not one. The same as `extractViews` of src/views.js (tests/fixtures/views.json)."""
    text = "" if html is None else str(html)
    comments = [(match.start(), match.end()) for match in _COMMENT.finditer(text)]
    views, kept, position = [], [], 0
    for match in _VIEW.finditer(text):
        if any(start <= match.start() < end for start, end in comments):
            continue
        attributes: dict[str, str] = {}
        for attribute in _ATTRIBUTE.finditer(match[1]):
            key = attribute[1].lower()
            if key not in attributes:
                value = next((group for group in attribute.groups()[1:] if group is not None), "")
                attributes[key] = _decode(value)
        views.append({
            "name": attributes.get("name", "").strip(),
            "sql": _decode(match[2]).strip(),
            "date_column": attributes.get("date-column", "").strip() or None,
            "line": text.count("\n", 0, match.start()) + 1,
        })
        kept.append(text[position:match.start()])
        position = match.end()
    kept.append(text[position:])
    return "".join(kept), views


_BARE = re.compile(r"""'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`|--[^\n]*|/\*[\s\S]*?(?:\*/|\Z)""")
_STARTS_AS_QUERY = re.compile(r"[\s(]*(select|with)\b", re.IGNORECASE)


def _view_problems(views: list[dict], *, tables: Any = None, max_views: int = MAX_VIEWS) -> list[dict[str, Any]]:
    """What can be said of the views of a dashboard without reading their SQL: `[{"code", "name", "line",
    "message"}]`, as `viewProblems` of src/views.js says it (the validator of a browser). `_check_view` reads it."""
    problems: list[dict] = []

    def report(code: str, view: dict | None, message: str) -> None:
        problems.append({"code": code, "name": (view or {}).get("name"), "line": (view or {}).get("line"), "message": message})

    if len(views) > max_views:
        report("view-limit", views[max_views], f"A dashboard has at most {max_views} views: this one has {len(views)}.")
    taken = {str(name).lower() for name in (tables or {})}
    seen: set[str] = set()
    for view in views:
        name, sql = view.get("name") or "", view.get("sql") or ""
        lower = name.lower()
        valid = bool(VIEW_NAME.fullmatch(name))
        if not valid:
            report("view-name", view, f'<source-view name="{name[:60]}">: the name of a view is letters, digits and _, starting with a letter: name="top_stores".')
        elif lower in seen:
            report("view-name", view, f'<source-view name="{name}">: two views have this name. Give each its own.')
        elif lower in taken or lower in _COMPILER_NAMES or lower.startswith("__"):
            report("view-name", view, f'<source-view name="{name}">: this name is taken (a table, or a word of SQL). Give the view another name.')
        seen.add(lower)
        where = f'<source-view name="{name}">' if valid else "The view"
        statements = [part for part in _BARE.sub(" ", sql).split(";") if part.strip()]
        if not sql.strip():
            report("view-syntax", view, f"{where} has no SQL: write one SELECT between <source-view> and </source-view>.")
        elif len(sql) > MAX_VIEW_SQL:
            report("view-too-long", view, f"{where} is too long ({len(sql)} characters, at most {MAX_VIEW_SQL}): aggregate in fewer steps.")
        elif len(statements) > 1:
            report("view-not-select", view, f"{where} holds {len(statements)} statements: write one SELECT, without ;.")
        elif not _STARTS_AS_QUERY.match(_BARE.sub(" ", sql)):
            report("view-not-select", view, f"{where} is not one SELECT: a view only reads (no INSERT, DELETE, UPDATE, CREATE, COPY, SET, SELECT INTO or FOR UPDATE).")
    return problems


# ---------------------------------------------------------------------------
# The views of a dashboard: checked, signed, given back
# ---------------------------------------------------------------------------

def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


class ViewRegistry:
    """The views of the dashboards: checked when a model writes them, signed, and given back to the queries.

    - `tables`: the allow-list, `{table: [columns]}`: what a view may read. The columns say which rights of the
      viewer apply to each table (`engine`).
    - `secret`: the key of the signatures (bytes or text, 32 characters or more). Keep it on the server; give
      the same one to every instance.
    - `dialect`: the SQL of your database, which the model writes the views in.
    - `describe(sql)`: optional, returns the columns of a checked view (a dry run: `limit 0`, an `EXPLAIN`). With
      it, the columns are checked (the date column) and given to the validator, and the database refuses what it
      would refuse at the first query.
    - `max_views`: views per dashboard (8).

    Extension points: `describe`; `check_sql` and `register` are its public methods, `engine` its engine on DuckDB."""

    def __init__(
        self,
        tables: dict[str, list[str]],
        *,
        secret: bytes | str,
        dialect: str = "duckdb",
        describe: Callable[[str], list[str]] | None = None,
        max_views: int = MAX_VIEWS,
        max_sql: int = MAX_VIEW_SQL,
    ) -> None:
        if not (isinstance(tables, dict) and all(isinstance(columns, list) for columns in tables.values())):
            raise TypeError("tables is { table: [columns] }: the tables a view may read, with their columns")
        secret = secret.encode() if isinstance(secret, str) else secret
        if not isinstance(secret, bytes) or len(secret) < 32:
            raise ValueError("secret is a key of 32 characters or more, the same for every instance of the server")
        self.tables = {str(name): [str(column) for column in columns] for name, columns in tables.items()}
        self.dialect = dialect
        self.describe = describe
        self.max_views = max_views
        self.max_sql = max_sql
        # A token signed for another allow-list or dialect is not valid here
        settings = json.dumps([dialect, sorted((name.lower(), sorted(columns)) for name, columns in self.tables.items())])
        self._key = hmac.new(secret, settings.encode(), hashlib.sha256).digest()
        self._resolve_cached = lru_cache(maxsize=256)(self._resolve_uncached)

    @classmethod
    def for_duckdb(cls, connection: Any, tables: dict[str, list[str]], *, secret: bytes | str, **options: Any) -> ViewRegistry:
        """A registry for views run on DuckDB (`engine`): its dialect, and the columns of each view read by
        `connection` without reading its rows (`describe`). `options`: `max_views`, `max_sql`."""
        return cls(tables, secret=secret, dialect="duckdb", describe=_duckdb_describe(connection), **options)

    def check_sql(self, sql: Any, *, name: str = "") -> dict[str, Any]:
        """One SELECT, checked on its syntax tree as the SQL of a view (the tables of `tables` only, no table function,
        nothing that writes): `{"sql": the SQL to run, "tables": [what it reads]}`, the SQL written by sqlglot from the
        checked tree, without comments. Raises `ViewError`. For SQL a model writes elsewhere (`query_data(sql=...)`)."""
        return _check_view(sql, tables=self.tables, dialect=self.dialect, name=name, max_length=self.max_sql)

    def capabilities(self) -> dict[str, Any]:
        """`capabilities.views`: what the validator and the reference of the tags read."""
        return {"dialect": self.dialect, "tables": {name: list(columns) for name, columns in self.tables.items()}, "max_views": self.max_views}

    def _check_one(self, view: dict, *, taken: Iterable[str] = (), describe: bool = True) -> dict[str, Any]:
        """One view `{"name", "sql", "date_column"}`, checked: `{"name", "sql", "date_column", "columns"}`, its SQL as
        it will run. `columns` is None without `describe`. Raises `ViewError`."""
        if not isinstance(view, dict):
            _refuse("view-name", "A view is { name, sql, date_column }.")
        name = view.get("name")
        if not isinstance(name, str) or not VIEW_NAME.fullmatch(name):
            _refuse("view-name", f'<source-view name="{str(name or "")[:60]}">: the name of a view is letters, digits and _, starting with a letter: name="top_stores".')
        lower = name.lower()
        if lower in {other.lower() for other in taken}:
            _refuse("view-name", f'<source-view name="{name}">: two views have this name. Give each its own.')
        if lower in _names(self.tables) or lower in _COMPILER_NAMES or lower.startswith("__") or not _is_plain_name(name):
            _refuse("view-name", f'<source-view name="{name}">: this name is taken (a table, or a word of SQL). Give the view another name.')
        checked = _check_view(view.get("sql"), tables=self.tables, dialect=self.dialect, name=name, max_length=self.max_sql)
        date_column = view.get("date_column")
        if date_column is not None and not (isinstance(date_column, str) and re.fullmatch(r"\w{1,100}", date_column)):
            _refuse("view-date-column", f'<source-view name="{name}">: date-column is the name of one column of the view (letters, digits and _), not an expression.')
        columns = None
        if self.describe is not None and describe:
            try:
                columns = [str(column) for column in self.describe(checked["sql"])]
            except Exception as error:  # noqa: BLE001 - the message of the database, for the model to correct
                message = " ".join(str(error).split())[:300]
                _refuse("view-database", f'<source-view name="{name}">: the database refuses it: {message}')
            if date_column and date_column.lower() not in {column.lower() for column in columns}:
                _refuse("view-date-column", f'<source-view name="{name}">: date-column="{date_column}" is not a column of the view. Its columns: {", ".join(columns)}.')
        return {"name": name, "sql": checked["sql"], "date_column": date_column or None, "columns": columns}

    def _problems(self, views: list[dict]) -> list[dict[str, Any]]:
        """Every problem of the views of a dashboard: `[{"code", "name", "line", "message"}]`, for the validator."""
        found, taken = [], []
        if len(views) > self.max_views:
            found.append({"code": "view-limit", "name": None, "line": views[self.max_views].get("line"), "message": f"A dashboard has at most {self.max_views} views: this one has {len(views)}."})
        for view in views:
            try:
                self._check_one(view, taken=taken)
            except ViewError as error:
                found.append({"code": error.code, "name": view.get("name"), "line": view.get("line"), "message": str(error)})
            taken.append(str(view.get("name") or ""))
        return found

    def _check(self, views: list[dict]) -> list[dict[str, Any]]:
        """The views of a dashboard, all checked (see `_check_one`). Raises `ViewError` at the first problem."""
        if not isinstance(views, list):
            raise TypeError("views is a list of { name, sql, date_column }, as extract_views gives them")
        if len(views) > self.max_views:
            _refuse("view-limit", f"A dashboard has at most {self.max_views} views: this one has {len(views)}.")
        checked: list[dict] = []
        for view in views:
            checked.append(self._check_one(view, taken=[item["name"] for item in checked]))
        return checked

    def register(self, views: list[dict]) -> str:
        """The views of a dashboard, checked and signed: the token the page sends with each batch. Nothing runs."""
        checked = self._check(views)
        payload = _b64(json.dumps(checked, separators=(",", ":"), ensure_ascii=False).encode())
        return f"{payload}.{_b64(hmac.new(self._key, payload.encode(), hashlib.sha256).digest())}"

    def engine(self, engine: Any, connection: Any, *, max_limit: int = 10_000) -> "ViewsEngine":
        """An engine that answers the views of a dashboard on DuckDB (`connection`) and sends every other query to
        `engine` (your engine: a file of measures, MetricFlow...): a `ViewsEngine`, whose
        `query(spec, rights=rights, options={"views": token})` reads the views of `token`."""
        return ViewsEngine(engine, connection, self, max_limit=max_limit)

    def _resolve(self, token: Any) -> dict[str, dict[str, Any]]:
        """`{name: view}` of a token given by `register`. Raises `ViewError` for any other text."""
        if token is None or token == "":
            return {}
        if not isinstance(token, str) or len(token) > MAX_TOKEN or token.count(".") != 1:
            _refuse("view-token", "The views of this dashboard are not the server's: open the dashboard again.")
        return self._resolve_cached(token)

    def _resolve_uncached(self, token: str) -> dict[str, dict[str, Any]]:
        payload, signature = token.split(".")
        expected = _b64(hmac.new(self._key, payload.encode(), hashlib.sha256).digest())
        if not hmac.compare_digest(signature, expected):
            _refuse("view-token", "The views of this dashboard are not the server's: open the dashboard again.")
        try:
            views = json.loads(_unb64(payload))
        except ValueError:
            _refuse("view-token", "The views of this dashboard are not the server's: open the dashboard again.")
        # Checked again: the signature says the server wrote the token, the check says what runs. A leaked secret
        # then gives no more than a model could write.
        resolved: dict[str, dict[str, Any]] = {}
        for view in views if isinstance(views, list) else [None]:
            checked = self._check_one(view, taken=resolved, describe=False)
            columns = view.get("columns")
            checked["columns"] = [str(column) for column in columns] if isinstance(columns, list) else None
            resolved[checked["name"]] = checked
        return resolved


# Words of SQL that the tokenizer of sqlglot reads as names, but a database does not, after `from`
_RESERVED = frozenset("""
  order group by limit having qualify window offset fetch on using natural cross inner outer full lateral
  as asc desc all any some distinct union intersect except where from select with values table
""".split()) | FORBIDDEN_WORDS


def _is_plain_name(name: str) -> bool:
    """A name SQL reads as a table where the compiler writes it (`from <name>`): not a keyword such as order."""
    sqlglot, _ = _sqlglot()
    if name.lower() in _RESERVED:
        return False
    tokens = sqlglot.Dialect.get_or_raise("duckdb").tokenize(name)
    return len(tokens) == 1 and tokens[0].token_type == sqlglot.tokens.TokenType.VAR


# ---------------------------------------------------------------------------
# The engine: views on DuckDB, every other query to your engine
# ---------------------------------------------------------------------------

def _duckdb_describe(connection: Any) -> Callable[[str], list[str]]:
    """`describe` for `ViewRegistry` on DuckDB: the columns of a view, without reading its rows."""
    def describe(sql: str) -> list[str]:
        cursor = connection.cursor().execute(f"select * from (\n{sql}\n) as __view__ limit 0")
        return [column[0] for column in cursor.description]
    return describe


def _secured(sql: str, registry: ViewRegistry, rights: dict | None) -> str:
    """The SQL of a view where each table it reads is replaced by its rows the viewer may see: the rights
    (`{column: allowed values}`) of the columns the table has. A table without such a column is read whole (a table
    of countries, of products). A right on no column of any table of the allow-list is refused: "Access denied"."""
    if not rights:
        return sql
    columns = {name.lower(): {column.lower(): column for column in values} for name, values in registry.tables.items()}
    every = {column for known in columns.values() for column in known}
    unknown = sorted(str(name) for name in rights if str(name).lower() not in every)
    if unknown:
        fail(f"Access denied: the rights of the viewer name {', '.join(unknown)[:200]}, which is no column of the tables a view may read")
    sqlglot, traverse_scope = _sqlglot()
    exp = sqlglot.exp
    tree = sqlglot.parse_one(sql, read=registry.dialect)
    for scope in list(traverse_scope(tree)):
        for table in scope.tables:
            if not table.args.get("db") and table.name in scope.cte_sources:
                continue
            known = columns.get(_full_name(table), {})
            conditions = []
            for column, allowed in rights.items():
                if str(column).lower() not in known:
                    continue
                values = allowed if isinstance(allowed, (list, tuple, set)) else [allowed]
                if not values:
                    conditions.append(exp.false())
                    continue
                literals = [exp.Literal.number(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else exp.Literal.string(str(value)) for value in values]
                conditions.append(exp.column(known[str(column).lower()], quoted=True).isin(*literals))
            if not conditions:
                continue
            alias = table.alias or table.name
            rows = exp.select("*").from_(exp.Table(this=table.this.copy(), db=table.args.get("db"), catalog=table.args.get("catalog"))).where(exp.and_(*conditions))
            table.replace(exp.Subquery(this=rows, alias=exp.TableAlias(this=exp.to_identifier(alias))))
    return tree.sql(dialect=registry.dialect)


def _plain(value: Any) -> Any:
    """A value of a row: a day as "YYYY-MM-DD" (date_trunc gives a timestamp at midnight), the rest as `plain`."""
    if isinstance(value, datetime.datetime) and value.time() == datetime.time() and value.tzinfo is None:
        return value.date().isoformat()
    return _json_plain(value)


def _column_rights(rights: Any) -> dict[str, Any] | None:
    """The rights a view is filtered by: `{column: allowed values}`, or None. Any other rights are refused, with
    what to give instead: the views read the tables themselves, and cannot filter them by an identity."""
    try:
        return checked_rights(rights)
    except TypeError:
        raise TypeError(f"the views of a dashboard filter the tables they read by column: their rights are {{column: allowed values}}, "
                        f"or None for every row, not {type(rights).__name__}. Without such rights, leave <source-view> and SQL out "
                        "(no ViewsEngine)") from None


class ViewsEngine(Engine):
    """Your engine, and the views of a dashboard on DuckDB. Build it with `registry.engine(engine, connection)`.

    The table-mode queries read the views of the dashboard: its token (`registry.register`) comes in `options`
    (`query(spec, rights=rights, options={"views": token})`, as `Engine.answer(batch, options=...)` gives the options of a
    request), or the view comes with the query (`"view": {"sql", "date_column"}`). Every other query goes to your
    engine, with the other options and the rights as they came: your engine reads them as it reads them, and
    `rights_key` is its own. The views read the tables themselves, so for a table-mode query and a SELECT the rights are
    `{column: allowed values}` (as `restrict_filters` takes them; None: every row), applied to each table a view reads
    by the columns `registry.tables` gives it; a right on no column of any table is refused ("Access denied"). Other
    rights (a user object, a token for an engine with security of its own) are refused there with a `TypeError`: this
    engine cannot filter a table by them. Run the views with a connection that only reads the tables of the
    allow-list. `check_select` and `select` take one SELECT (`query_data(sql=...)`).
    Extension points: those of `Engine`."""

    def __init__(self, engine: Any, connection: Any, registry: ViewRegistry, *, max_limit: int) -> None:
        self.engine = engine
        self.connection = connection
        self.registry = registry
        self.max_limit = max_limit

    @property
    def dictionary(self) -> dict[str, Any]:
        return self.engine.dictionary

    def capabilities(self) -> dict[str, Any]:
        """The capabilities of your engine, with the table mode (on the views of the dashboard) and `views`."""
        own = dict(self.engine.capabilities())
        own["modes"] = list(dict.fromkeys([*own.get("modes", []), "table"]))
        own.setdefault("tables", {})  # table mode reads the views of the dashboard, no other table
        own["views"] = self.registry.capabilities()
        return own

    def prompt_text(self) -> str:
        """The names of your engine, as it writes them for a model."""
        inner = getattr(self.engine, "prompt_text", None)
        return inner() if inner is not None else super().prompt_text()

    def validation_options(self) -> dict[str, Any]:
        """`Artifact.validate(engine)`, each `<source-view>` checked as this engine will check it (`views=`), and the
        checks of your engine (a `MeasuresEngine` checks its queries as it would)."""
        inner = self.engine.validation_options() if isinstance(self.engine, Engine) else {}
        return {**inner, "capabilities": self.capabilities(), "views": self.registry}

    def rights_key(self, rights: Rights) -> str:
        """The key of your engine: it receives the same rights."""
        return rights_key(self.engine, rights)

    def check_select(self, sql: Any) -> str:
        """One SELECT on the tables of the registry, checked (`registry.check_sql`) and written by sqlglot: the SQL
        as it runs. Raises `ViewError` (a `ValueError`)."""
        return self.registry.check_sql(sql)["sql"]

    def select(self, sql: Any, *, rights: Rights) -> tuple[list[str], list[tuple]]:
        """`(columns, rows)` of one checked SELECT, `max_limit` rows at most, each table it reads replaced by the rows
        `rights` lets the viewer see (by the columns `registry.tables` gives it; a right on none: "Access denied")."""
        rights = _column_rights(rights)
        restrict_filters(None, rights)  # an empty scope is "nothing": refused, as for a view
        relation = _secured(self.check_select(sql), self.registry, rights)
        cursor = self.connection.cursor().execute(f"select * from (\n{relation}\n) as result limit {int(self.max_limit)}")
        return [column[0] for column in cursor.description], cursor.fetchall()

    def query(self, spec: Any, *, rights: Rights, options: dict | None = None) -> dict[str, Any]:
        """A query of the dashboard. `options["views"]`: the token of its views (`ViewRegistry.register`). A
        table-mode query reads one of them; any other query goes to your engine, with the other options.

        A table-mode query may also carry its view: `{"mode": "table", "table": "top_stores", ...,
        "view": {"sql", "date_column"}}`, as `<source-api>` and a Claude artifact send a `<source-view>` of their
        page. It is checked here (`_check_view`, then the database), at each run, before it runs."""
        payload = spec
        options = dict(options) if isinstance(options, dict) else options
        views = options.pop("views", None) if isinstance(options, dict) else None
        options = options or None
        if _is_capabilities_query(payload):
            return {"capabilities": self.capabilities()}
        if isinstance(payload, dict) and payload.get("mode") == "table" and "view" in payload:
            view = payload["view"]
            if not isinstance(view, dict):
                fail('"view" is { "sql": "select ...", "date_column": "..." }: the <source-view> of the table.')
            payload = {key: value for key, value in payload.items() if key != "view"}
            views = self.registry.register([{"name": payload.get("table"), "sql": view.get("sql"), "date_column": view.get("date_column")}])
        if not (isinstance(payload, dict) and payload.get("mode") == "table"):
            if views and isinstance(payload, dict) and isinstance(payload.get("filters"), dict):
                # The filters of the page are shared by name: a click on a column of a view (region) is not a
                # dimension of your engine, which would refuse the query. Those it does not know are left out.
                dictionary = self.engine.dictionary
                known = {*dictionary.get("dimensions", []), *dictionary.get("attributes", [])}
                payload = {**payload, "filters": {name: value for name, value in payload["filters"].items() if name in known}}
            return self.engine.query(payload, rights=rights) if options is None else self.engine.query(payload, rights=rights, options=options)
        rights = _column_rights(rights)
        spec = sanitize_spec(payload, max_limit=self.max_limit)
        restrict_filters(None, rights)  # an empty scope is "nothing": refused, as your engine refuses it
        known = self.registry._resolve(views)
        view = known.get(spec["table"])
        if view is None:
            names = ", ".join(known) or "none"
            fail(f"Unknown table: {spec['table']}. A query with table reads a <source-view> of this dashboard (its views: {names}).")
        columns = view.get("columns")
        if columns is None:
            columns = _duckdb_describe(self.connection)(view["sql"])
        name = view["name"]
        # The filters of the page this view can answer: those on its columns (a click on a dimension it lacks is not)
        spec = {**spec, "filters": _applicable_filters(spec.get("filters"), columns)}
        compiled = compile_sql(spec, tables={name: columns}, date_columns={name: view["date_column"]} if view.get("date_column") else None, check="ast")
        relation = _secured(view["sql"], self.registry, rights)
        if compiled.startswith("with\n"):
            sql = f"with {name} as (\n{relation}\n),\n{compiled[len('with') + 1:]}"
        else:
            sql = f"with {name} as (\n{relation}\n)\n{compiled}"
        cursor = self.connection.cursor().execute(sql)
        names = [column[0] for column in cursor.description]
        rows = [{key: _plain(value) for key, value in zip(names, row)} for row in cursor.fetchmany(self.max_limit)]
        # The columns of the answer, read from the query as compile_sql read it (`bin_width` when bins were cut);
        # a query of no measure nor dimension selects every column of the view
        described = columns_for(spec) or [{"name": column} for column in names]
        return {"contract": spec["contract"], "columns": described, "rows": rows, "meta": {"certified": False, "view": name}}
