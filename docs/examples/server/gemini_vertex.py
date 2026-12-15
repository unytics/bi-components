"""A model for the playground: Gemini on Vertex AI, as the account the server runs as (no API key).

    BIC_MODEL=gemini_vertex:ask
    BIC_GEMINI_PROJECT=my-project          # the project billed (Vertex AI API on, the account: roles/aiplatform.user)
    BIC_GEMINI_LOCATION=global             # or a region, or `eu` / `us`
    BIC_GEMINI_MODEL=gemini-3.8-flash
    BIC_GEMINI_USD_PER_M_INPUT=1.50        # the prices of that model and location, for the daily cap (usage.py)
    BIC_GEMINI_USD_PER_M_OUTPUT=7.50

`ask(*, system, messages, tools)` is the contract of bi_components.agent: the messages of the conversation and the
tools of the MCP server in, `{"text", "tool_calls", "usage"}` out. `ask.stream` (`stream`) is the same call, streamed
(generate_content_stream): the summaries of its thinking (`include_thoughts`) and its text as Gemini writes them, then
its calls and its usage, which the loop of the package turns into the events the page shows as they come. The client of Google (google-genai, `vertexai=True`)
authenticates with Application Default Credentials: on Cloud Run, the runtime account of the service.

- The messages map to the contents of Gemini: `user` and `tool` (a function response) as the user, `assistant` (its text
  and its function calls) as the model. Gemini signs its function calls (a thought signature) and checks the
  signature when the call comes back in the history: it travels in the id of the call, which the page sends back.
- `usage` gives the tokens and what they cost (`cost_usd`): the thinking of the model is billed as output. usage.py
  counts it against the daily cap.
- When Vertex AI refuses the account (no role, API off, unknown model) or is over its quota, `ModelUnavailable` (a
  LookupError) says that the assistant is off: the page shows it, the rest of the playground works.
"""

from __future__ import annotations

import base64
import binascii
import json
import os
from typing import Any, AsyncIterator

PRICES = {"input": 1.50, "output": 7.50}   # USD per 1M tokens, gemini-3.8-flash, global, standard (see the deploy)


class ModelUnavailable(LookupError):
    """The model cannot be reached: the assistant is off."""


_CLIENT: Any = None


def client() -> Any:
    """The client of Vertex AI, made at the first question (the import takes a while)."""
    global _CLIENT
    if _CLIENT is None:
        from google import genai

        project = (os.environ.get("BIC_GEMINI_PROJECT") or os.environ.get("GOOGLE_CLOUD_PROJECT") or "").strip() or None
        _CLIENT = genai.Client(vertexai=True, project=project, location=(os.environ.get("BIC_GEMINI_LOCATION") or "global").strip())
    return _CLIENT


def model_id() -> str:
    return (os.environ.get("BIC_GEMINI_MODEL") or "gemini-3.8-flash").strip()


def label() -> str:
    """The name the page shows for the model: « Gemini 3.8 Flash » for gemini-3.8-flash."""
    return " ".join(word.capitalize() for word in model_id().replace("_", "-").split("-") if word)


def price(kind: str) -> float:
    value = (os.environ.get(f"BIC_GEMINI_USD_PER_M_{kind.upper()}") or "").strip()
    return float(value) if value else PRICES[kind]


# ---------------------------------------------------------------------------------------------- The ids of the calls

def call_id(number: int, signature: bytes | None) -> str:
    """The id of a function call: its number, and the thought signature Gemini gave it (to send it back)."""
    return f"g{number}.{base64.urlsafe_b64encode(signature).decode('ascii')}" if signature else f"g{number}"


def signature_of(identifier: Any) -> bytes | None:
    _, dot, encoded = str(identifier or "").partition(".")
    if not dot or not encoded:
        return None
    try:
        return base64.b64decode(encoded.encode("ascii"), altchars=b"-_", validate=True) or None
    except (binascii.Error, ValueError):
        return None


# ---------------------------------------------------------------------------------------------- The request

def contents_of(messages: list[dict]) -> list[dict]:
    """The contents of Gemini for the messages of bi_components.agent: the parts of two messages of the same role in a
    row are joined (the results of several calls answer them at once)."""
    contents: list[dict] = []

    def add(role: str, parts: list[dict]) -> None:
        if not parts:
            return
        if contents and contents[-1]["role"] == role:
            contents[-1]["parts"].extend(parts)
        else:
            contents.append({"role": role, "parts": parts})

    for message in messages:
        role = message.get("role")
        if role == "user":
            add("user", [{"text": str(message.get("content") or "")}])
        elif role == "assistant":
            parts = [{"text": message["content"]}] if message.get("content") else []
            for call in message.get("tool_calls") or []:
                part: dict = {"function_call": {"name": call["name"], "args": call.get("arguments") or {}}}
                signature = signature_of(call.get("id"))
                if signature:
                    part["thought_signature"] = signature
                parts.append(part)
            add("model", parts)
        elif role == "tool":
            key = "error" if message.get("is_error") else "output"
            add("user", [{"function_response": {"name": message.get("name"), "response": {key: str(message.get("content") or "")}}}])
    return contents


def config_of(system: str, tools: list[dict]) -> dict:
    declarations = [{"name": tool["name"], "description": tool.get("description") or "", "parameters_json_schema": tool.get("input_schema") or {"type": "object"}}
                    for tool in tools]
    # The summaries of the thinking come with the answer: the page shows them as the model thinks (never sent back)
    return {"system_instruction": system or None, "tools": [{"function_declarations": declarations}] if declarations else None,
            "automatic_function_calling": {"disable": True}, "thinking_config": {"include_thoughts": True}}


# ---------------------------------------------------------------------------------------------- The reply

def usage_of(metadata: Any) -> dict:
    """The tokens of a reply and what they cost: the prompt (and what tools added to it) as input, the answer and
    the thinking as output."""
    count = lambda name: int(getattr(metadata, name, None) or 0)  # noqa: E731
    input_tokens = count("prompt_token_count") + count("tool_use_prompt_token_count")
    output_tokens = count("candidates_token_count") + count("thoughts_token_count")
    cost = (input_tokens * price("input") + output_tokens * price("output")) / 1_000_000
    return {"input_tokens": input_tokens, "output_tokens": output_tokens, "cost_usd": round(cost, 6)}


def reply_of(response: Any) -> dict:
    candidates = getattr(response, "candidates", None) or []
    content = getattr(candidates[0], "content", None) if candidates else None
    parts = getattr(content, "parts", None) or []
    texts, calls = [], []
    for part in parts:
        if getattr(part, "function_call", None) is not None:
            call = part.function_call
            arguments = call.args if isinstance(call.args, dict) else json.loads(json.dumps(call.args or {}, default=str))
            calls.append({"id": call_id(len(calls), getattr(part, "thought_signature", None)), "name": call.name, "arguments": arguments})
        elif getattr(part, "text", None) and not getattr(part, "thought", False):
            texts.append(part.text)
    return {"text": "".join(texts), "tool_calls": calls, "usage": usage_of(getattr(response, "usage_metadata", None))}


def unavailable(error: Exception) -> ModelUnavailable | None:
    """The refusals that turn the assistant off, as ModelUnavailable; None for any other error."""
    code = getattr(error, "code", None)
    if type(error).__name__ in ("DefaultCredentialsError", "RefreshError"):   # google.auth: no account to call it as
        return ModelUnavailable("The assistant is off: this server has no credentials for its model")
    if code in (401, 403):
        return ModelUnavailable("The assistant is off: this server may not call its model (Vertex AI refused its account)")
    if code == 404:
        return ModelUnavailable(f"The assistant is off: the model {model_id()} is not available to this server")
    if code == 429:
        return ModelUnavailable("The assistant is busy: try again in a minute")
    return None


def _refused(error: Exception) -> Exception:
    """A refusal of Vertex AI turns the assistant off (ModelUnavailable); anything else is raised as is."""
    return unavailable(error) or error


async def ask(*, system: str, messages: list[dict], tools: list[dict]) -> dict:
    """One call of Gemini: `{"text", "tool_calls", "usage"}`."""
    try:
        response = await client().aio.models.generate_content(model=model_id(), contents=contents_of(messages), config=config_of(system, tools))
    except Exception as error:  # noqa: BLE001
        refused = _refused(error)
        if refused is error:
            raise
        raise refused from None
    return reply_of(response)


async def stream(*, system: str, messages: list[dict], tools: list[dict]) -> AsyncIterator[dict]:
    """One call of Gemini, streamed: `{"thinking": delta}` and `{"text": delta}` as they come, then
    `{"tool_calls", "usage"}` (the usage of the last chunk that has one: the whole call)."""
    calls: list[dict] = []
    metadata = None
    try:
        chunks = await client().aio.models.generate_content_stream(model=model_id(), contents=contents_of(messages), config=config_of(system, tools))
        async for chunk in chunks:
            metadata = getattr(chunk, "usage_metadata", None) or metadata
            candidates = getattr(chunk, "candidates", None) or []
            content = getattr(candidates[0], "content", None) if candidates else None
            for part in getattr(content, "parts", None) or []:
                if getattr(part, "function_call", None) is not None:
                    call = part.function_call
                    arguments = call.args if isinstance(call.args, dict) else json.loads(json.dumps(call.args or {}, default=str))
                    calls.append({"id": call_id(len(calls), getattr(part, "thought_signature", None)), "name": call.name, "arguments": arguments})
                elif getattr(part, "text", None):
                    yield {"thinking" if getattr(part, "thought", False) else "text": part.text}
    except Exception as error:  # noqa: BLE001
        refused = _refused(error)
        if refused is error:
            raise
        raise refused from None
    yield {"tool_calls": calls, "usage": usage_of(metadata)}


ask.stream = stream   # the loop of the package streams with it (BIC_MODEL=gemini_vertex:ask)
