"""Cube, the semantic layer, on the same orders (docs/examples/cube): asked by the playground page, not by this server.

The page asks Cube from the visitor's browser, as a Host with DuckDB-WASM does: each query of the frame is checked
by embedDashboard, then sent to Cube with the token of the viewer (createCubeEngine); the frame keeps no network
access and never sees a token. This server only reads Cube's data model, for the prompt of a model and the
validator. CUBE_URL gives another Cube, e.g. http://localhost:4000/cubejs-api/v1. Delete this file (and the Cube
lines of server.py) if you do not use Cube.
"""

from __future__ import annotations

import json
import os
from functools import cached_property
from pathlib import Path

from bi_components import CubeEngine, Engine, Rights


class CubeFromThePage:
    """Cube as the playground offers it: its address, and what it declares (the engine of the package on its /meta,
    never called for rows)."""

    name = "Cube"
    description = "Asked with the viewer's token"

    def __init__(self, url: str | None = None, meta: Path = Path(__file__).with_name("cube_meta.json"), *, rows=None, dates=None):
        self.url = (url or os.environ.get("CUBE_URL") or "https://unytics.io/bi-components/examples/cube-api/v1").rstrip("/")
        # Cube keeps its own copy of the orders, with the dates of the file (docs/examples/cube/model): `rows`, an
        # engine of this server on the same rows, answers query_data for the model; `dates`, (first day, last day)
        self.rows = rows
        self.dates = dates
        # Its data model, as its /meta answers it (the one of tests/fixtures/cube_answers.json: the tests check they
        # match). After a change of docs/examples/cube/model, record it again.
        self.meta_file = meta

    @cached_property
    def engine(self):
        meta = json.loads(self.meta_file.read_text(encoding="utf-8"))
        return CubeEngine(self.url, transport=lambda path, query, headers: meta if path == "meta" else {"error": "Asked by the browser"})

    def capabilities(self) -> dict:
        """What Cube answers to {"mode": "capabilities"}: its measures and dimensions, and the comparison methods it
        declares (prev_period, yoy, mom, yoy_364). A model is told these, and the validator checks against them."""
        return self.engine.capabilities()

    def prompt_text(self) -> str:
        return self.engine.prompt_text()


class CubeForTheTools(Engine):
    """Cube as the tools of the playground's model see it (agent.py): what Cube declares, against which show_dashboard
    and save_artifact check a dashboard (its names, its comparisons such as yoy_364), and the rows of `rows`, an
    engine of this server on the same orders as Cube (the dates of the file), for query_data. This server never asks Cube for rows: the page does,
    for the dashboards of its panel, with the token of the viewer."""

    def __init__(self, cube: CubeFromThePage, rows):
        self.cube = cube
        self.rows = rows

    def capabilities(self) -> dict:
        return self.cube.capabilities()

    def query(self, spec, *, rights: Rights, options=None):
        return self.rows.query(spec, rights=rights, options=options)

    def rights_key(self, rights: Rights) -> str:
        # The rights go to `rows`: the key is its own
        return self.rows.rights_key(rights)
