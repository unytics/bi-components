"""A model for demos and tests, without a key: it answers with recorded steps, through the same loop
(`bi_components.agent.Agent`) and the same tools as a connected model.

    from bi_components.agent import Agent
    from bi_components.testing import recorded_model

    model = recorded_model([
        {"text": "", "calls": [{"name": "query_data", "arguments": {"measures": ["revenue"], "by": ["country"]}}]},
        {"text": "Revenue by country.", "calls": [{"name": "show_dashboard", "arguments": {
            "html": '<bar-chart table="$q1" by="country" measure="revenue"></bar-chart>'}}]},
        {"text": "Here it is."},
    ])
    turn = Agent(model, server).turn_sync([{"role": "user", "content": "Revenue by country?"}])
"""

from __future__ import annotations

import re
from typing import Any, Callable

__all__ = ["recorded_model"]

_RESULT = re.compile(r'"id": "(q_[0-9a-f]{8})"')
_SAVED = re.compile(r"\bsaved, version \d+: \S*?([0-9a-f]{16})\b")


def recorded_model(steps: list[dict]) -> Callable[..., dict]:
    """A model that answers with the recorded steps, one per call: `{"text", "calls": [{"name", "arguments"}]}`.
    In the arguments, "$q1" is the name of the first result of query_data in the conversation, "$a1" the id of its
    first saved artifact: read in the results of the tools, as a model reads them. For demos and tests: no key."""
    pending = list(steps)

    def model(*, system, messages, tools):  # noqa: ARG001 - the signature of a model
        step = pending.pop(0)
        found: dict[str, list[str]] = {"q": [], "a": []}
        for message in messages:
            if message["role"] == "tool" and not message["is_error"]:
                for kind, pattern in (("q", _RESULT), ("a", _SAVED)):
                    for name in pattern.findall(message["content"]):
                        if name not in found[kind]:
                            found[kind].append(name)

        def filled(value: Any) -> Any:
            if isinstance(value, str):
                return re.sub(r"\$([qa])(\d+)", lambda match: found[match[1]][int(match[2]) - 1], value)
            if isinstance(value, list):
                return [filled(item) for item in value]
            if isinstance(value, dict):
                return {key: filled(item) for key, item in value.items()}
            return value

        calls = [{"id": f"call_{len(messages)}_{number}", "name": call["name"], "arguments": filled(call["arguments"])} for number, call in enumerate(step.get("calls", []))]
        return {"text": step.get("text", ""), "tool_calls": calls}

    return model
