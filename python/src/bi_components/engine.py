"""What every engine answers, whatever answers its queries: DuckDB on a file of measures, Cube, MetricFlow, the dbt
Semantic Layer, or your own.

    from bi_components import duckdb_engine, Limits

    engine = duckdb_engine("measures.yaml", connection)              # or cube_engine, metricflow_engine, ...
    engine.answer(body, rights={"country": ["France"]})              # a request of <source-api> -> {"answers": ...}
    engine.capabilities()                                             # the answer to {"mode": "capabilities"}
    engine.reference(setup="sandbox")                                 # the tags it accepts, for a model
    engine.prompt_text()                                              # its names, for a model

A dashboard is checked against an engine with `Artifact(html=html).validate(engine)`, and its outputs (the email,
the cards, Excel, PNG) rendered with `Artifact(html=html).render(engine, rights=rights)`.

An engine of your own is a subclass of `Engine` with two methods: `query(spec, rights)`, one query of a component,
and `capabilities()`, what it accepts. The others come with the class.

`rights` is always the same thing: the rights of the viewer, `{dimension: allowed values}` as `restrict_filters`
takes them (None: every row). The engine applies them to every query.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Callable

from .batch import Limits, _answer_queries

__all__ = ["Engine"]


class Engine(ABC):
    """An engine: it answers the queries of the components, with the rights of the viewer (`rights`).

    Subclass it with `query` and `capabilities`; `answer`, `reference` and `prompt_text` use them, and so do
    `Artifact.render(engine)` and `Artifact.validate(engine)`.
    Extension points: `query`, `capabilities` (required); `prompt_text`, `check_select` and `select`, `_validate_dashboard` (optional)."""

    @abstractmethod
    def query(self, spec: Any, rights: dict | None = None, *, options: dict | None = None) -> dict[str, Any]:
        """One query of a component, as the page sent it, checked (`sanitize_spec`), with `rights` applied
        (`restrict_filters`). Returns `{"rows": [...], "meta": {...}}`. Raises `QueryError` (a `ValueError`) to refuse
        it: its message is shown where the chart would be. `options`: the options of the page (`<option-filter>`)."""

    @abstractmethod
    def capabilities(self) -> dict[str, Any]:
        """What the engine accepts, the answer to `{"mode": "capabilities"}` (`bi_components.contract.build_capabilities`):
        its modes, comparisons, dictionary, params. The validator and the reference of a model read it."""

    @property
    def dictionary(self) -> dict[str, Any]:
        """`{"metrics", "dimensions", "attributes", "synonyms"}`: the names of `capabilities()`, for the validator."""
        from ._attributes import capabilities_dictionary, check_capabilities

        return capabilities_dictionary(check_capabilities(self.capabilities())) or {"metrics": [], "dimensions": [], "attributes": [], "synonyms": {}}

    def answer(self, batch: Any, *, rights: dict | None = None, limits: Limits = Limits(), options: dict | None = None,
               on_event: Callable[[dict[str, Any]], Any] | None = None) -> dict[str, Any]:
        """Answers one request of `<source-api>`: `{"queries": {id: spec}}` (or the queries alone) ->
        `{"answers": {id: {"rows", "meta"} | {"error"}}}`, ready for `json.dumps`.

        - `rights`: the rights of the viewer, `{dimension: allowed values}`, applied to each query (None: every row).
        - `limits`: what one answer and the batch may hold (`Limits`; a field set to None: no limit). An answer
          past them is refused, not cut. Each `meta` gets `computed_at`.
        - `options`: the options of the page (`<option-filter>`), when the request gives them next to its queries.
        - `on_event(event)`: called after each query, to log it (`{"type": "query" | "query_refused", "mode",
          "measures", "dimensions", "row_count", "duration_ms", ...}`), never a row nor a value of a filter.

        `{"mode": "capabilities"}` is answered with `capabilities()`. One query that fails does not fail the others:
        a `QueryError` (any `ValueError`) is the answer of that query, any other exception is logged (logger
        `bi_components`) and answered "Query failed". Raises `QueryError` when `batch` is not a batch of at most
        `limits.max_queries` queries: answer it with a 400."""
        def resolve(spec: Any) -> Any:
            return self.query(spec, rights) if options is None else self.query(spec, rights, options=options)

        return {"answers": _answer_queries(batch, resolve, limits=limits, on_event=on_event,
                                          capabilities=self.capabilities)}

    def check_select(self, sql: str) -> str:
        """Optional: one SELECT a model wrote (`query_data(sql=...)` of `bi_components.mcp`), checked: the SQL as it
        will run. Raises a `ValueError` to refuse it. The base class takes named measures only: NotImplementedError."""
        raise NotImplementedError(f"{type(self).__name__} takes named measures only, no SQL")

    def select(self, sql: str, rights: dict | None = None) -> tuple[list[str], list[tuple]]:
        """Optional: `(columns, rows)` of one SELECT (`check_select` first), with `rights` applied to each table it
        reads. The base class takes named measures only: NotImplementedError."""
        raise NotImplementedError(f"{type(self).__name__} takes named measures only, no SQL")

    def _validate_dashboard(self, html: Any, **options: Any) -> dict[str, Any]:
        """What `Artifact(html=html).validate(self, **options)` says: the validator, against what this engine
        accepts. An engine with checks of its own (a file of measures, views) overrides it and adds them."""
        from .validate import _validate_dashboard

        return _validate_dashboard(html, **{"capabilities": self.capabilities(), **options})

    def reference(self, *, setup: str | None = None, outputs: bool = True) -> str:
        """The reference of the tags for the prompt of a model, without what this engine refuses (with named measures
        only: no table, where, date-column, bins, sources, <tables-list> or <table-columns>). With `setup="sandbox"`,
        without what a sandboxed frame refuses or ignores too (sources, where, <url-state>). With `outputs=False`,
        without the output tags (<output-email>...). The port of `componentsReference` (src/manifest.js)."""
        from .prompt import _components_reference

        return _components_reference(capabilities=self.capabilities(), setup=setup, outputs=outputs)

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
