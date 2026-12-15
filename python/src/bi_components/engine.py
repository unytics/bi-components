"""What every engine answers, whatever answers its queries: DuckDB on a file of measures, Cube, MetricFlow, the dbt
Semantic Layer, or your own.

    from bi_components import duckdb_engine, Limits

    engine = duckdb_engine("measures.yaml", connection)              # or cube_engine, metricflow_engine, ...
    engine.answer(body, user={"country": ["France"]})                # a request of <source-api> -> {"answers": ...}
    engine.capabilities()                                             # the answer to {"mode": "capabilities"}
    engine.validate_dashboard(html, setup="sandbox")                  # {"ok", "errors", "warnings"}
    engine.render_outputs(html, user=rights, today="2026-12-14")      # the email, the cards, Excel, PNG

An engine of your own is a subclass of `Engine` with two methods: `query(spec, user)`, one query of a component,
and `capabilities()`, what it accepts. The others come with the class.

`user` is always the same thing: the rights of the viewer, `{dimension: allowed values}` as `restrict_filters`
takes them (None: every row). The engine applies them to every query.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import TYPE_CHECKING, Any, Callable, Iterable

from .batch import Limits, _answer_queries

if TYPE_CHECKING:
    from .outputs import RenderResult

__all__ = ["Engine"]


class Engine(ABC):
    """An engine: it answers the queries of the components, with the rights of the viewer (`user`).

    Subclass it with `query` and `capabilities`; `answer`, `validate_dashboard` and `render_outputs` use them."""

    @abstractmethod
    def query(self, spec: Any, user: dict | None = None, *, options: dict | None = None) -> dict[str, Any]:
        """One query of a component, as the page sent it, checked (`validate_spec`), with the rights of `user` applied
        (`restrict_filters`). Returns `{"rows": [...], "meta": {...}}`. Raises `QueryError` (a `ValueError`) to refuse
        it: its message is shown where the chart would be. `options`: the options of the page (`<option-filter>`)."""

    @abstractmethod
    def capabilities(self) -> dict[str, Any]:
        """What the engine accepts, the answer to `{"mode": "capabilities"}` (`bi_components.contract.capabilities`):
        its modes, comparisons, dictionary, params. The validator and the reference of a model read it."""

    @property
    def dictionary(self) -> dict[str, Any]:
        """`{"metrics", "dimensions", "attributes", "synonyms"}`: the names of `capabilities()`, for the validator."""
        from ._attributes import capabilities_dictionary, check_capabilities

        return capabilities_dictionary(check_capabilities(self.capabilities())) or {"metrics": [], "dimensions": [], "attributes": [], "synonyms": {}}

    def answer(self, batch: Any, *, user: dict | None = None, limits: Limits = Limits(), options: dict | None = None,
               on_event: Callable[[dict[str, Any]], Any] | None = None) -> dict[str, Any]:
        """Answers one request of `<source-api>`: `{"queries": {id: spec}}` (or the queries alone) ->
        `{"answers": {id: {"rows", "meta"} | {"error"}}}`, ready for `json.dumps`.

        - `user`: the rights of the viewer, applied to each query.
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
            return self.query(spec, user) if options is None else self.query(spec, user, options=options)

        return {"answers": _answer_queries(batch, resolve, limits=limits, on_event=on_event,
                                          capabilities=self.capabilities)}

    def validate_dashboard(self, html: Any, **options: Any) -> dict[str, Any]:
        """`validate_dashboard` of `bi_components.validate` against what this engine accepts: the names of its
        dictionary, its comparisons and params, and each query of the page as the engine would check it.
        `options`: those of `validate_dashboard` (`setup="sandbox"`, `checks`, `frozen_only`, `figures`...).
        Returns `{"ok", "errors", "warnings"}`."""
        from .validate import validate_dashboard

        return validate_dashboard(html, **{"capabilities": self.capabilities(), **options})

    def render_outputs(self, html: str, output: str | Iterable[str] | None = None, *, user: dict | None = None,
                       **options: Any) -> "RenderResult":
        """The outputs a dashboard declares (an email with its images and attachments, the cards of Teams, Slack and
        Google Chat, Excel, PNG), their queries answered by this engine with the rights of `user` (whoever the output
        is for), the filters frozen at their defaults. It renders, the host sends (`bi_components.channels`).

        - `output`: only this output, or these (an id, or a kind: email, teams, slack, google_chat, xlsx, png).
        - `options`: `today`, `timezone`, `frozen_by`, `computed_at`, and those of `Plan.render` (`link`,
          `link_hosts`, `allow_errors`, `lang`, `now`).

        The same as `Artifact(html=html).render(self, ...)`; the steps one by one: `Artifact.plan`, `Plan.answer`,
        `Plan.render`."""
        from .outputs._api import _plan

        today, timezone = options.pop("today", None), options.pop("timezone", None)
        frozen_by, computed_at = options.pop("frozen_by", None), options.pop("computed_at", None)
        plan = _plan(html, output, today=today, timezone=timezone)
        answers = plan.answer(self, user=user, frozen_by=frozen_by, computed_at=computed_at)
        return plan.render(answers, output, timezone=timezone, **options)
