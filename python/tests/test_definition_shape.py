"""PROTOTYPE (branch claude/proto-two-types): the short shape of a definition, the same cases as tests/definition_shape.test.mjs."""

import json
from pathlib import Path

import pytest

from bi_components._definition_shape import ShapeError, from_shape

FIXTURE = json.loads((Path(__file__).resolve().parents[2] / "tests" / "fixtures" / "definition_shape.json").read_text())


@pytest.mark.parametrize("case", FIXTURE["cases"], ids=[case["definition"]["tag"] for case in FIXTURE["cases"]])
def test_short_shape(case):
    if "error" in case:
        with pytest.raises(ShapeError) as raised:
            from_shape(case["definition"], FIXTURE["shared"])
        assert str(raised.value) == case["error"]
    else:
        assert json.loads(json.dumps(from_shape(case["definition"], FIXTURE["shared"]))) == case["result"]
