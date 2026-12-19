"""What every engine answers, whatever answers its queries: DuckDB on a file of measures, Cube, MetricFlow, the dbt
Semantic Layer, or your own.

    from bi_components import MeasuresEngine, Limits

    engine = MeasuresEngine("measures.yaml", connection)               # or CubeEngine, MetricFlowEngine, ...
    engine.answer(body, rights={"country": ["France"]})              # a request of <source-api> -> {"answers": ...}
    engine.capabilities()                                             # the answer to {"mode": "capabilities"}
    engine.reference(setup="sandbox")                                 # the tags it accepts, for a model
    engine.prompt_text()                                              # its names, for a model

A dashboard is checked against an engine with `Artifact(html=html).validate(engine)`, and its outputs (the email,
the cards, Excel, PNG) rendered with `Artifact(html=html).render(engine, rights=rights)`.

An engine of your own is a subclass of `Engine` with two methods: `query(spec, *, rights, options=None)`, one query
of a component, and `capabilities()`, what it accepts. The others come with the class.

`rights` is always required, and opaque to the library: the rights the query runs with, whatever the host and its
engine agree on (a dict, a user object, a token). Not always the viewer's: a scheduled send runs with the rights of
its owner or of each recipient, a shared artifact may run with those of its author. The library hands them to the
engine and never reads them; it binds what it keeps (the results of `query_data` and their names, the answers kept
by `bi_components.streamlit`) to their key, `engine.rights_key(rights)`. None means nothing to the library: the
engines of this package read it as every row; an engine of yours decides, and may refuse it.

The engines of this package read `{dimension: allowed values}`, as `restrict_filters` takes them: None and `{}` read
every row; a dimension allowed `[]` reads nothing; a right on a name the engine does not know is refused
(`QueryError("Access denied: ...")`), never ignored. That convention helps an engine without security of its own. An
engine whose source has its own (a security context, row access policies, row level security) receives the identity
that source expects, and defines `rights_key`.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Callable

from ._rights import Rights, default_rights_key
from .batch import Limits, _answer_queries

__all__ = ["Engine", "Rights"]


class Engine(ABC):
    """An engine: it answers the queries of the components, with the rights it is given (`rights`, opaque to the
    library).

    Subclass it with `query` and `capabilities`; `answer`, `reference` and `prompt_text` use them, and so do
    `Artifact.render(engine)` and `Artifact.validate(engine)`.

    Extension points, the methods a subclass writes:

    - `query(spec, *, rights, options=None)` and `capabilities()`: required;
    - `rights_key(rights)`: the key of the rights, required when they are neither None nor a mapping (see its
      docstring); an engine that wraps another returns the key of the engine it hands the rights to;
    - `prompt_text()`: the names a model reads, when `capabilities()` does not say enough;
    - `check_select(sql)` and `select(sql, *, rights)`: one SELECT a model wrote (`query_data(sql=...)`);
    - `validation_options()`: what `Artifact.validate(engine)` gives the validator besides `capabilities()` (a
      file of measures, `max_limit`, views). An engine that wraps another returns
      `{**inner.validation_options(), ...}`."""

    @abstractmethod
    def query(self, spec: Any, *, rights: Rights, options: dict | None = None) -> dict[str, Any]:
        """One query of a component, as the page sent it, checked (`sanitize_spec`), with `rights` applied as
        your engine reads them (the engines of this package: `{dimension: allowed values}`, with `restrict_filters`;
        a right on a name the engine does not know raises `QueryError("Access denied: ...")`).
        Returns `{"contract", "columns", "rows", "meta"}`: `columns` describes each column of the rows, in the order to
        display (`bi_components.answer.columns_for(spec)` writes those of a query); the periods of a time series are
        in the column `date`. Raises `QueryError` (a `ValueError`) to refuse it: its message is
        shown where the chart would be. `options`: the options of the page (`<option-filter>`)."""

    @abstractmethod
    def capabilities(self) -> dict[str, Any]:
        """What the engine accepts, the answer to `{"mode": "capabilities"}` (`bi_components.contract.build_capabilities`):
        its modes, comparisons, dictionary, params. The validator and the reference of a model read it."""

    @property
    def dictionary(self) -> dict[str, Any]:
        """`{"measures", "dimensions", "attributes", "synonyms"}`: the names of `capabilities()`, in the shape of the
        `dictionary` option of the validator (the JavaScript contract: a query's measures are measures)."""
        from ._attributes import capabilities_dictionary, check_capabilities

        return capabilities_dictionary(check_capabilities(self.capabilities())) or {"measures": [], "dimensions": [], "attributes": [], "synonyms": {}}

    def answer(self, batch: Any, *, rights: Rights, limits: Limits = Limits(), options: dict | None = None,
               on_event: Callable[[dict[str, Any]], Any] | None = None) -> dict[str, Any]:
        """Answers one request of `<source-api>`: `{"queries": {id: spec}}` (or the queries alone) ->
        `{"answers": {id: {"contract", "columns", "rows", "meta"} | {"contract", "error"}}}`, ready for `json.dumps`.

        - `rights`: the rights the queries run with, handed to `query` as they are, never read here. Required (the
          engines of this package: `{dimension: allowed values}`, `rights=None` reads every row).
        - `limits`: what one answer and the batch may hold (`Limits`; a field set to None: no limit). An answer
          past them is refused, not cut. Each `meta` gets `computed_at`. An answer of `query` that does not describe its
          rows in `columns` is refused (`bi_components.answer.check_answer`).
        - `options`: the options of the page (`<option-filter>`), when the request gives them next to its queries.
        - `on_event(event)`: called after each query, to log it (`{"type": "query" | "query_refused", "mode",
          "measures", "dimensions", "row_count", "duration_ms", ...}`), never a row nor a value of a filter.

        `{"mode": "capabilities"}` is answered with `capabilities()`. One query that fails does not fail the others:
        the message of a `QueryError` is the answer of that query; any other exception is logged (logger
        `bi_components`) and answered "Query failed". Raises `QueryError` when `batch` is not a batch of at most
        `limits.max_queries` queries: answer it with a 400."""
        def resolve(spec: Any) -> Any:
            return self.query(spec, rights=rights) if options is None else self.query(spec, rights=rights, options=options)

        return {"answers": _answer_queries(batch, resolve, limits=limits, on_event=on_event,
                                          capabilities=self.capabilities)}

    def rights_key(self, rights: Rights) -> str:
        """The key of `rights`: one text that stands for them where the library keeps or signs a result (the
        `ResultStore` of `query_data` and the names `q_...` of its results, the answers `bi_components.streamlit`
        keeps). Those paths call it first, so an engine that needs one and lacks it fails on its first query.

        Its contract:

        - deterministic across processes and restarts: the names of results are HMACs that every instance sharing
          `result_secret` must compute alike, and a `ResultStore` may be shared (never `id(rights)` nor `hash()`);
        - different for rights that may see different rows (and the same for equal rights, or results are computed
          again for nothing);
        - no secret in clear: result stores keep it and it is signed into the names; hash a token
          (`hashlib.sha256`), or give the stable id of the user and of their groups.

        By default: a canonical text of None or a mapping (the dimension-filter convention of the engines
        of this package; None and `{}` give the same key); any other object raises `TypeError`. An engine that wraps
        others returns the key of the engine it hands the rights to."""
        return default_rights_key(rights)

    def check_select(self, sql: str) -> str:
        """Optional: one SELECT a model wrote (`query_data(sql=...)` of `bi_components.mcp`), checked: the SQL as it
        will run. Raises a `QueryError` to refuse it. The base class takes named measures only: NotImplementedError."""
        raise NotImplementedError(f"{type(self).__name__} takes named measures only, no SQL")

    def select(self, sql: str, *, rights: Rights) -> tuple[list[str], list[tuple]]:
        """Optional: `(columns, rows)` of one SELECT (`check_select` first), with `rights` applied to each table it
        reads (`ViewsEngine`: a right on no column of any table, `QueryError("Access denied: ...")`). The base class
        takes named measures only: NotImplementedError."""
        raise NotImplementedError(f"{type(self).__name__} takes named measures only, no SQL")

    def validation_options(self) -> dict[str, Any]:
        """What `Artifact(html=html).validate(self)` gives the validator: `capabilities` by default. An engine with
        checks of its own adds them (a file of measures: `measures` and `max_limit`; views: `views`); options given
        to `validate` win."""
        return {"capabilities": self.capabilities()}

    def reference(self, *, setup: str | None = None, outputs: bool = True, components: Any = None, define: bool = False) -> str:
        """The reference of the tags for the prompt of a model, without what this engine refuses (with named measures
        only: no table, where, date-column, bins, sources, <tables-list> or <table-columns>). With `setup="sandbox"`,
        without what a sandboxed frame refuses or ignores too (sources, where, <url-state>). With `outputs=False`,
        without the output tags (<output-email>...). With `components` (the file of `bi-components manifest
        --components`), the components a page defines outside the library too. With `define=True`, it ends with how a
        dashboard defines a component of its own, for a Host that shows such dashboards. The port of
        `componentsReference` (src/manifest.js)."""
        from .prompt import _components_reference

        return _components_reference(capabilities=self.capabilities(), setup=setup, outputs=outputs, components=components, define=define)

    def prompt_text(self) -> str:
        """The names a model may write, as text: the measures, the dimensions and the params of `capabilities()`.
        The engines of this package write those of their file or semantic layer, with their descriptions."""
        from .prompt import _dictionary_text

        return _dictionary_text(capabilities=self.capabilities())

    @staticmethod
    def schema(name: str) -> dict[str, Any]:
        """The JSON Schema `query-spec`, `answer` or `answers` (the answers file of the outputs) of the contract, as a
        dict: for `jsonschema`, in a test of your engine."""
        from .contract import _schema

        return _schema(name)
