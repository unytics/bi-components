"""The rights a query runs with, in one place: their type, their key, and the convention of the package's engines.

`rights` is opaque to the library: it carries them from the host to the engine on every path (`Engine.query`,
`Engine.answer`, the tools of `bi_components.mcp`, `Artifact.render`, `bi_components.streamlit`) without reading them,
and binds cached results to their key, `engine.rights_key(rights)` (`rights_key` below when the engine has no such
method). What they are (a dict, a user object, a token) is agreed between the host and its engine.

The engines of this package (and any engine that takes the same convention) read them as `{dimension: allowed
values}` (a dimension, or a column for SQL a model wrote), or None: `checked_rights`, `refuse_unknown_rights`,
`restrict_filters`. None and `{}` both read every row: None is how a host writes it, `{}` a viewer restricted on
nothing. A dimension allowed no value (`[]`) reads nothing. A right on a name the engine does not know is refused
("Access denied"): it never reads more rows than the right allows by being ignored.
"""

from __future__ import annotations

import json
from typing import Any, Iterable, Mapping

from .errors import QueryError

# Whatever the host and its engine agree on: `{dimension: allowed values}` or None for the engines of this package,
# a user object or a token for an engine with security of its own. The library never reads it.
Rights = Any


def checked_rights(rights: Any) -> dict[str, Any] | None:
    """The rights of the dimension-filter convention as a dict (None stays None). Raises `TypeError` for anything but
    None or a mapping of names. Used by the engines of this package, inside their `query`, never by the library."""
    if rights is None:
        return None
    if not isinstance(rights, Mapping) or not all(isinstance(name, str) and name for name in rights):
        raise TypeError("rights is {dimension: allowed values}, or None for every row")
    return dict(rights)


def refuse_unknown_rights(rights: Any, known: Iterable[str], what: str = "a dimension of this engine") -> None:
    """Raises `QueryError("Access denied: ...")` when a right names something `known` does not hold: a right that
    would be ignored would read every row."""
    names = set(known)
    unknown = sorted(str(name) for name in (rights or {}) if name not in names)
    if unknown:
        raise QueryError(f"Access denied: the rights of the viewer name {', '.join(unknown)[:200]}, which is not {what}")


def canonical_rights(rights: Any) -> str:
    """Rights of the dimension-filter convention as one text, the same for the same rights whatever their order.
    None and `{}` (every row) are the same text. The default `Engine.rights_key` of None or a mapping."""
    rights = checked_rights(rights)
    if not rights:
        return "*"
    def values(allowed: Any) -> list:
        items = list(allowed) if isinstance(allowed, (list, tuple, set, frozenset)) else [allowed]
        return sorted((json.dumps(item, sort_keys=True, default=str) for item in items))
    return json.dumps({name: values(allowed) for name, allowed in rights.items()}, sort_keys=True, separators=(",", ":"))


def default_rights_key(rights: Any) -> str:
    """The key `Engine.rights_key` gives by default: `canonical_rights` of None or a mapping. Any other object raises
    `TypeError`: the library never guesses a key (`str(rights)`, `id(rights)`) that could bind a result to other rows."""
    if rights is None or isinstance(rights, Mapping):
        return canonical_rights(rights)
    raise TypeError(f"your engine receives rights of type {type(rights).__name__}: define rights_key(rights) to give their cache key")


def rights_key(engine: Any, rights: Any) -> str:
    """The key of `rights` for `engine`: `engine.rights_key(rights)`, or `default_rights_key` for an engine that is not
    an `Engine` and has no such method (a duck-typed engine with `query` alone). Raises `TypeError` when it is not a
    text."""
    method = getattr(engine, "rights_key", None)
    key = method(rights) if callable(method) else default_rights_key(rights)
    if not isinstance(key, str):
        raise TypeError(f"rights_key(rights) returns a str, not {type(key).__name__}")
    return key
