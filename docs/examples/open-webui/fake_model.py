"""A recorded model, for trying the example without one: an OpenAI-compatible endpoint that replays
recorded_conversation.json, whatever the question.

    python fake_model.py            # http://localhost:8099/v1, model "recorded-analyst"
    DELAY=1.5 python fake_model.py  # waits 1.5 s before each answer, as a model would (for the video)

Each answer is the next turn of the recording: a call of a tool, or the last text. The turn is the number of tool
results since the last message of the user, so a new question starts the recording again. The names of the tools
are taken from the request (Open WebUI may add a prefix). Python only, no dependency.
"""

from __future__ import annotations

import json
import os
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

RECORDING = json.loads((Path(__file__).with_name("recorded_conversation.json")).read_text(encoding="utf-8"))
MODEL = "recorded-analyst"
DELAY = float(os.environ.get("DELAY", 0))


def next_turn(messages: list[dict]) -> dict:
    """The turn to answer: one per tool result after the last message of the user."""
    last_user = max((index for index, message in enumerate(messages) if message.get("role") == "user"), default=-1)
    done = sum(1 for message in messages[last_user + 1:] if message.get("role") == "tool")
    return RECORDING["turns"][min(done, len(RECORDING["turns"]) - 1)]


def tool_name(tools: list[dict], recorded: str) -> str:
    names = [tool.get("function", {}).get("name", "") for tool in tools or []]
    return next((name for name in names if name == recorded or name.endswith(recorded)), recorded)


def completion(body: dict) -> dict:
    """The message of the next turn, as a chat completion."""
    turn = next_turn(body.get("messages") or [])
    if "text" in turn:
        message = {"role": "assistant", "content": turn["text"]}
    else:
        message = {"role": "assistant", "content": None, "tool_calls": [{
            "id": f"call_{int(time.time() * 1000)}",
            "type": "function",
            "function": {"name": tool_name(body.get("tools"), turn["tool"]), "arguments": json.dumps(turn["arguments"])},
        }]}
    return message


class Handler(BaseHTTPRequestHandler):
    def _json(self, data: dict, status: int = 200) -> None:
        payload = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):  # noqa: N802 - the name http.server calls
        if self.path.rstrip("/").endswith("/models"):
            return self._json({"object": "list", "data": [{"id": MODEL, "object": "model", "owned_by": "recording"}]})
        self._json({"error": "not found"}, 404)

    def do_POST(self):  # noqa: N802
        if not self.path.rstrip("/").endswith("/chat/completions"):
            return self._json({"error": "not found"}, 404)
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        message = completion(body)
        time.sleep(DELAY)  # each request has its own thread: the requests of Open WebUI do not wait for each other
        finish = "tool_calls" if message.get("tool_calls") else "stop"
        base = {"id": "chatcmpl-recorded", "created": int(time.time()), "model": MODEL}
        if not body.get("stream"):
            return self._json({**base, "object": "chat.completion", "choices": [{"index": 0, "message": message, "finish_reason": finish}]})
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        delta = {"role": "assistant", "content": message["content"]} if message["content"] else {"role": "assistant"}
        if message.get("tool_calls"):
            delta["tool_calls"] = [{"index": 0, **call} for call in message["tool_calls"]]
        for choice in ({"index": 0, "delta": delta, "finish_reason": None}, {"index": 0, "delta": {}, "finish_reason": finish}):
            self.wfile.write(f"data: {json.dumps({**base, 'object': 'chat.completion.chunk', 'choices': [choice]})}\n\n".encode())
        self.wfile.write(b"data: [DONE]\n\n")

    def log_message(self, *args):  # quiet
        pass


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8099))
    print(f"A recorded model on http://localhost:{port}/v1 (model {MODEL})")
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
