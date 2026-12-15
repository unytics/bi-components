"""The key of a query: src/outputs/key.js. The same query has the same key in JavaScript and in Python.

A SHA-256 of the canonical JSON of the query, 16 hexadecimal characters. Canonical JSON: object keys sorted, the
value lists of ``filters`` sorted, everything else in its order (``measures`` and ``dimensions`` keep theirs).
Numbers are written as JavaScript writes them (1, not 1.0). tests/fixtures/frozen_keys.json holds the cases both
languages check.
"""

from __future__ import annotations

import hashlib
import json
import math
from functools import cmp_to_key
from typing import Any


def _type(value: Any) -> str:
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, (int, float)):
        return "number"
    if isinstance(value, str):
        return "string"
    return "object"


def _compare(a: Any, b: Any) -> int:
    ta, tb = _type(a), _type(b)
    if ta != tb:
        return -1 if ta < tb else 1
    if ta == "object":
        return 0
    return -1 if a < b else 1 if a > b else 0


def _canonical(value: Any, path: str = "") -> Any:
    if isinstance(value, (list, tuple)):
        items = [_canonical(item, f"{path}[]") for item in value]
        if path.startswith("filters.") and "[]" not in path and not path.endswith(".between"):
            return sorted(items, key=cmp_to_key(_compare))
        return items
    if isinstance(value, dict):
        return {key: _canonical(value[key], f"{path}.{key}" if path else key) for key in sorted(value)}
    return value


def _number(value: float | int) -> str:
    """A number as JSON.stringify writes it."""
    if isinstance(value, int):
        return str(value)
    if not math.isfinite(value):
        return "null"
    if value.is_integer() and abs(value) < 1e21:
        return str(int(value))
    text = repr(value)
    if "e" in text:
        mantissa, exponent = text.split("e")
        sign = "-" if exponent.startswith("-") else "+"
        text = f"{mantissa}e{sign}{int(exponent.lstrip('+-'))}"
    return text


def _dump(value: Any) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return _number(value)
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, list):
        return "[" + ",".join(_dump(item) for item in value) + "]"
    if isinstance(value, dict):
        return "{" + ",".join(f"{json.dumps(str(key), ensure_ascii=False)}:{_dump(item)}" for key, item in value.items()) + "}"
    raise TypeError(f"{type(value).__name__} is not JSON")


def canonical_json(spec: Any) -> str:
    """The canonical JSON of a query, as canonicalJson of JavaScript writes it."""
    return _dump(_canonical(spec))


def query_key(spec: Any) -> str:
    """The key of a query: 16 hexadecimal characters."""
    return hashlib.sha256(canonical_json(spec).encode("utf-8")).hexdigest()[:16]
