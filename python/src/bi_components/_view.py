"""View values (src/view.js): an attribute whose whole value is `$name` reads the value `name` of the view of the
page, `$name|text` reads `text` until the view has one. The validator reads a page at its defaults: an attribute
with a fallback is checked with it, one without is left out (its value is chosen in the page)."""

from __future__ import annotations

import re

_REFERENCE = re.compile(r"^\$((?:[A-Za-z_][\w-]{0,63}\.)?[A-Za-z_]\w{0,99})(?:\|([\s\S]*))?$")


def view_reference(value: object) -> dict | None:
    """'$measure|revenue' -> {"name": "measure", "fallback": "revenue"}; '$measure' -> fallback None; else None."""
    if not isinstance(value, str) or value.startswith("$$"):
        return None
    match = _REFERENCE.match(value.strip())
    if not match:
        return None
    return {"name": match[1], "fallback": None if match[2] is None else match[2].strip()}


def resolve_value(value: object, view: dict | None = None) -> object:
    """The value an attribute is read with: None when absent (no value in the view and no fallback, or an empty one)."""
    if isinstance(value, str) and value.startswith("$$"):
        return value[1:]
    reference = view_reference(value)
    if reference is None:
        return value
    own = (view or {}).get(reference["name"])
    if own is None:
        return reference["fallback"]
    return None if own == "" else str(own)


def resolve_attributes(attrs: dict, view: dict | None = None) -> dict:
    """{name: value as written} -> {name: value as read}, the attributes that resolve to nothing left out."""
    resolved = {}
    for name, value in attrs.items():
        read = resolve_value(value, view)
        if read is not None:
            resolved[name] = read
    return resolved
