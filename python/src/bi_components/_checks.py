"""What a component cannot draw, as data: the rules of `query.check` of a definition.

The same as `src/checks.js`, line for line: the validator reads the rules of each component from the manifest
(`components[tag].check`: the library, a bundle, `bi-components manifest --components`) or from the
`<script type="application/json" data-bi-definition>` of a page, and reports the first rule broken.
"""

from __future__ import annotations

import json
import math
import re
from typing import Any

from ._js import js_number, pattern, trim

_TEST = re.compile(r"(not )?(?:(written|absent|integer)|(count|number)(=|!=|<=|>=|<|>)(-?\d+(?:\.\d+)?)|matches (.+))", re.DOTALL | re.ASCII)
_COMPARE = {
    "=": lambda a, b: a == b, "!=": lambda a, b: a != b, "<": lambda a, b: a < b,
    "<=": lambda a, b: a <= b, ">": lambda a, b: a > b, ">=": lambda a, b: a >= b,
}


def _dump(value: Any) -> str:
    """`JSON.stringify`"""
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def _as_number(value: Any) -> float:
    return js_number(value) if isinstance(value, str) and trim(value) != "" else math.nan


def _passes(value: Any, test: str) -> bool:
    from ._attributes import split_list

    match = _TEST.fullmatch(test)
    assert match is not None
    not_, word, measured, op, operand, regex = match.groups()
    if word in ("written", "absent"):
        result = (value is not None) == (word == "written")
    elif word == "integer":
        number = _as_number(value)
        result = math.isfinite(number) and number == int(number)
    elif measured == "count":
        result = _COMPARE[op](len(split_list(value)), float(operand))
    elif measured == "number":
        number = _as_number(value)
        result = math.isfinite(number) and _COMPARE[op](number, float(operand))
    else:
        result = value is not None and pattern(regex).search(str(value)) is not None
    return not result if not_ else result


def _holds(condition: Any, attrs: dict) -> bool:
    if isinstance(condition, list):
        return any(_holds(one, attrs) for one in condition)
    return all(all(_passes(attrs.get(name), test) for test in (tests if isinstance(tests, list) else [tests])) for name, tests in condition.items())


def _names_of(condition: Any) -> list[str]:
    return [name for one in condition for name in _names_of(one)] if isinstance(condition, list) else list(condition)


def broken_rule(rules: list | None, attrs: dict) -> dict | None:
    """The first rule the attributes break: {code, message}, or None."""
    from ._attributes import split_list

    for rule in rules or []:
        if _holds(rule["if"], attrs):
            names = set(_names_of(rule["if"]))

            def first(match: re.Match) -> str:
                name = match.group(1)
                if name not in names:
                    return match.group(0)
                values = split_list(attrs.get(name))
                return values[0] if values else ""

            return {"code": rule["code"], "message": re.sub(r"\{([a-z][a-z0-9-]*)\}", first, rule["message"])}
    return None


def _valid_pattern(test: str) -> bool:
    match = _TEST.fullmatch(test)
    try:
        pattern((match.group(6) if match else None) or "")
        return True
    except re.error:
        return False


def _wrong_condition(condition: Any) -> str | None:
    """A condition written wrong: its text, or None."""
    if isinstance(condition, list):
        return next((wrong for wrong in map(_wrong_condition, condition) if wrong), None) if condition else "[]"
    tests = [one if isinstance(one, list) else [one] for one in condition.values()] if isinstance(condition, dict) else []
    if not tests:
        return _dump(condition)
    wrong = next((listed for listed in tests if not listed or any(not (isinstance(test, str) and _TEST.fullmatch(test) and _valid_pattern(test)) for test in listed)), None)
    return None if wrong is None else _dump(wrong)


def check_problem(rules: Any) -> str | None:
    """What is wrong with the rules of query.check written by hand, or None."""
    if not isinstance(rules, list):
        return "query.check is data: a list of rules [{ if: { measure: 'count>1' }, code: 'several-measures', message: '...' }] (docs/reference/define.md), not a function."
    for rule in rules:
        well_formed = isinstance(rule, dict) and isinstance(rule.get("code"), str) and isinstance(rule.get("message"), str) and "if" in rule
        wrong = _wrong_condition(rule["if"]) if well_formed else _dump(rule)
        if wrong:
            return (f"query.check: {wrong} is not a rule {{ if, code, message }}: if is {{ attribute: test }} (all of them) or a list of those "
                    "(one of them), a test is written, absent, count>1, number>0, integer, matches <pattern>, or not <test>.")
    return None
