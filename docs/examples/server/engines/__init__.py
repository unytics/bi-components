"""The engines: what answers the queries of the dashboards. One file per engine; delete those you do not use.

An engine is any object with
- `query(spec, rights) -> {"rows": [...], "meta": {...}}`: one query of a component, checked (raise a ValueError,
  e.g. bi_components.QueryError, to refuse it: its message is shown in the component), with the rights of the
  viewer (`{dimension: [allowed values]}`, as bi_components.restrict_filters takes them; None: every row);
- `capabilities`: what it answers (bi_components.capabilities), for {"mode": "capabilities"} and the validator.

The engines of the Python package have both: `load_measures(...).duckdb(connection)`, `metricflow_engine`,
`dbt_semantic_layer_engine`, `cube_engine`. To plug your own (a warehouse, an API): write a class with these two,
or wrap one of the package's, as duckdb.py does, and instantiate it in server.py.

- duckdb.py: the file of measures and the views of the dashboards, on DuckDB (the MCP tools, and the playground)
- metricflow.py, dbt_semantic_layer.py: the semantic layer of dbt, local or hosted (the playground)
- cube.py: Cube, which the playground page asks itself (this server only reads its data model)

An engine whose library takes long to import (MetricFlow, the SDK of dbt) is given as `LazyEngine(build)`: offered at
once, built at its first query, so the server starts without it.
"""

from __future__ import annotations

import threading
from typing import Any, Callable


class Engines:
    """The engines a page may choose, by id: the playground's account menu ("Metrics engine"). The first is the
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


class LazyEngine:
    """The engine `build()` returns, built at its first use (a query, its capabilities, any attribute), once, then
    kept: the server answers its first request before importing MetricFlow or the SDK of dbt. A build that fails raises
    at each use, as a ValueError: the component that asked shows it, the other engines answer."""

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
                        raise ValueError(self._why_not) from error
        return self._engine

    def query(self, spec: Any, rights: Any) -> dict:
        return self.engine.query(spec, rights)

    @property
    def capabilities(self) -> dict:
        return self.engine.capabilities

    def __getattr__(self, name: str) -> Any:
        if name.startswith("_"):
            raise AttributeError(name)
        return getattr(self.engine, name)
