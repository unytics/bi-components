"""The engines: what answers the queries of the dashboards. One file per engine; delete those you do not use.

An engine is a `bi_components.Engine`, with
- `query(spec, *, rights, options=None) -> {"columns": [...], "rows": [...], "meta": {...}}`: one query of a component, checked (raise
  a bi_components.QueryError to refuse it: its message is shown in the component), with the rights of the viewer
  (`rights`, opaque to the library; here `{dimension: [allowed values]}`, as bi_components.spec.restrict_filters
  takes them; None: every row; a right on a name the engine does not know: QueryError("Access denied: ..."));
- `capabilities()`: what it answers (bi_components.contract.build_capabilities), for {"mode": "capabilities"} and the validator;
- `rights_key(rights)`: the key of the rights, which binds the results kept for them; the class gives it for a dict
  or None, an engine that wraps another returns that engine's (as each wrapper here does);
and from the class `answer(batch, rights=..., limits=...)` (the queries of a page), `reference()` and `prompt_text()` (for a
model); `Artifact(html=html).validate(engine)` checks a dashboard against it and `Artifact(html=html).render(engine,
rights=...)` renders its outputs.

The engines of the Python package are `MeasuresEngine(measures, connection)`, `MetricFlowEngine`,
`DbtSemanticLayerEngine` and `CubeEngine`. To plug your own (a warehouse, an API): subclass `Engine` with these
two, or wrap one of the package's, as duckdb.py does (`PlaygroundEngine`), and instantiate it in server.py.

- duckdb.py: the file of measures and the views of the dashboards, on DuckDB (the MCP tools, and the playground)
- metricflow.py, dbt_semantic_layer.py: the semantic layer of dbt, local or hosted (the playground)
- cube.py: Cube, which the playground page asks itself (this server only reads its data model)

The playground page names the engine of each request: `PageEngine(engines)` is the one engine it gives to
`create_chat_app`, which answers with the engine and the rights of `Viewing(engine, rights)` (`Playground.caller`),
and adds `last_batch` (its timing, shown under the panel).

An engine whose library takes long to import (MetricFlow, the SDK of dbt) is given as `LazyEngine(build)`: offered at
once, so the server starts without it, and built in the background once the server listens (`warm_up`), or at its
first query if that comes first.
"""

from __future__ import annotations

import logging
import threading
import time
from dataclasses import dataclass
from typing import Any, Callable

from bi_components import Engine, QueryError, Rights


class Engines:
    """The engines a page may choose, by id: the playground's account menu ("Measures engine"). The first is the
    default: an unknown id gets it, never an error."""

    def __init__(self):
        self.running: dict[str, Any] = {}
        self.off: dict[str, str] = {}
        self.names: dict[str, dict[str, str]] = {}

    def add(self, engine_id: str, name: str, description: str, engine: Any, why_not: str | None = None) -> "Engines":
        """Offers `engine` as `engine_id`. Without an engine: offered disabled with `why_not`, or not at all."""
        self.names[engine_id] = {"name": name, "description": description}
        if engine is not None:
            self.running[engine_id] = engine
        elif why_not:
            self.off[engine_id] = why_not
        return self

    @property
    def default(self) -> str:
        return next(iter(self.running))

    def __contains__(self, engine_id: Any) -> bool:
        return engine_id in self.running

    def get(self, engine_id: Any) -> tuple[str, Any]:
        """(the id, the engine) chosen: the default for an id that does not run here."""
        engine_id = engine_id if engine_id in self.running else self.default
        return engine_id, self.running[engine_id]

    def choices(self, asked_by_the_page: list[dict] = ()) -> list[dict]:
        """What the page offers: the engines that run here, those the page asks itself (Cube), then those that
        cannot run here, disabled with the reason."""
        return ([{"id": engine_id, **self.names[engine_id]} for engine_id in self.running] + list(asked_by_the_page)
                + [{"id": engine_id, **self.names[engine_id], "disabled": reason} for engine_id, reason in self.off.items()])


class LazyEngine(Engine):
    """The engine `build()` returns, built at its first use (a query, its capabilities, any attribute), once, then
    kept: the server answers its first request before importing MetricFlow or the SDK of dbt. A build that fails raises
    at each use, as a QueryError: the component that asked shows it, the other engines answer."""

    def __init__(self, build: Callable[[], Any], why_not: str = "This engine could not be built on this server"):
        self._build = build
        self._why_not = why_not
        self._engine: Any = None
        self._lock = threading.Lock()

    @property
    def engine(self) -> Any:
        if self._engine is None:
            with self._lock:
                if self._engine is None:
                    try:
                        self._engine = self._build()
                    except Exception as error:  # noqa: BLE001 - logged where it is built; the page reads why
                        raise QueryError(self._why_not) from error
        return self._engine

    @property
    def built(self) -> bool:
        return self._engine is not None

    def warm(self) -> bool:
        """Builds the engine now, if it is not built: True once built. A failure is logged, never raised: the first
        query tries again and says why."""
        try:
            self.engine
        except QueryError as error:
            logging.getLogger("bi_components").warning("Warm-up: %s (%s)", self._why_not, error.__cause__ or error)
            return False
        return True

    def query(self, spec: Any, *, rights: Rights, options: dict | None = None) -> dict:
        return self.engine.query(spec, rights=rights) if options is None else self.engine.query(spec, rights=rights, options=options)

    def capabilities(self) -> dict:
        return self.engine.capabilities()

    def rights_key(self, rights: Rights) -> str:
        # A wrapper hands the rights to the engine it wraps: the key is that engine's
        return self.engine.rights_key(rights)

    def validation_options(self) -> dict:
        return self.engine.validation_options()

    def prompt_text(self) -> str:
        return self.engine.prompt_text()

    @property
    def dictionary(self) -> dict:
        return self.engine.dictionary

    def __getattr__(self, name: str) -> Any:
        if name.startswith("_"):
            raise AttributeError(name)
        return getattr(self.engine, name)


@dataclass(frozen=True)
class Viewing:
    """The rights of a request of the playground page, as its engine reads them (`Caller.rights`, opaque to the
    library): the engine the person chose, and the rights of the viewer they picked."""
    engine: str
    rights: Rights


class PageEngine(Engine):
    """The engines of the page as the one engine of the routes of the chat kit (`create_chat_app`, server.py): each
    batch of queries goes to the engine chosen in the page, with the rights of its viewer, both in the rights of the
    caller (`Viewing`: Playground.caller reads them in what the page sends with its queries). Its answer says which
    engine answered, and how long it took (`last_batch`: the note of the Measures engine dialog)."""

    def __init__(self, engines: Engines):
        self.engines = engines

    def chosen(self, rights: Any) -> tuple[str, Any, Rights]:
        if not isinstance(rights, Viewing):
            raise QueryError("The playground reads with Viewing(engine, rights): the engine and the viewer of the page")
        engine_id, engine = self.engines.get(rights.engine)
        return engine_id, engine, rights.rights

    def answer(self, batch: Any, *, rights: Any, **options: Any) -> dict[str, Any]:
        engine_id, engine, viewer = self.chosen(rights)
        started = time.perf_counter()
        answered = engine.answer(batch, rights=viewer, **options)
        return {**answered, "last_batch": {"total": len(answered.get("answers") or {}), "engine_ms": round((time.perf_counter() - started) * 1000, 1),
                                           "engine": self.engines.names[engine_id]["name"]}}

    def query(self, spec: Any, *, rights: Any, options: dict | None = None) -> dict:
        _, engine, viewer = self.chosen(rights)
        return engine.query(spec, rights=viewer) if options is None else engine.query(spec, rights=viewer, options=options)

    def capabilities(self) -> dict:
        return self.engines.running[self.engines.default].capabilities()

    def rights_key(self, rights: Any) -> str:
        engine_id, engine, viewer = self.chosen(rights)
        return f"{engine_id}:{engine.rights_key(viewer)}"


def warm_up(engines: Engines) -> threading.Thread:
    """Builds the lazy engines of `engines` one after the other, in a thread of their own, and returns it at once:
    the server calls it once it started, so that it listens first and its first query rarely pays the import of
    MetricFlow or of the SDK of dbt. A query that comes during the build waits for that build (the lock of
    LazyEngine), never builds a second engine. A failure is logged; the other engines are built all the same."""
    log = logging.getLogger("bi_components")

    def run() -> None:
        for engine_id, engine in list(engines.running.items()):
            if isinstance(engine, LazyEngine) and not engine.built:
                started = time.monotonic()
                try:
                    if engine.warm():
                        log.info("Warm-up: %s built in %.1f s", engine_id, time.monotonic() - started)
                except Exception:  # noqa: BLE001 - a warm-up never stops the server
                    log.exception("Warm-up of %s failed", engine_id)

    thread = threading.Thread(target=run, name="warm-up", daemon=True)
    thread.start()
    return thread
