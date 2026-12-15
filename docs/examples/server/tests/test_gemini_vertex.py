"""Tests of gemini_vertex.py, the model of the playground on Vertex AI. No network: a fake client answers with the
shapes of google-genai, and the requests are checked against the types of google-genai.

    python -m pytest docs/examples/server/tests/test_gemini_vertex.py
"""

from __future__ import annotations

import asyncio
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

from bi_components.agent import checked_history  # noqa: E402
from bi_components.agent import reply_of as package_reply_of  # noqa: E402
from google.genai import errors, types  # noqa: E402

import gemini_vertex  # noqa: E402
from gemini_vertex import ModelUnavailable, ask, call_id, contents_of, signature_of  # noqa: E402
from usage import Usage  # noqa: E402

TOOLS = [{"name": "query_data", "description": "Reads figures", "input_schema": {"type": "object", "properties": {"metrics": {"type": "array", "items": {"type": "string"}}}}}]


def response(*parts, prompt=1000, output=200, thoughts=300):
    return SimpleNamespace(candidates=[SimpleNamespace(content=SimpleNamespace(parts=list(parts)))],
                           usage_metadata=SimpleNamespace(prompt_token_count=prompt, candidates_token_count=output, thoughts_token_count=thoughts,
                                                          tool_use_prompt_token_count=None))


class FakeModels:
    def __init__(self, answers):
        self.answers = list(answers)
        self.requests = []

    async def generate_content(self, *, model, contents, config):
        # what google-genai would send: the contents and the configuration must be valid for its types
        self.requests.append({"model": model, "contents": [types.Content.model_validate(content) for content in contents],
                              "config": types.GenerateContentConfig.model_validate(config)})
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


    async def generate_content_stream(self, *, model, contents, config):
        self.requests.append({"model": model, "contents": [types.Content.model_validate(content) for content in contents],
                              "config": types.GenerateContentConfig.model_validate(config)})
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer

        async def chunks():
            for chunk in answer:
                if isinstance(chunk, Exception):
                    raise chunk
                yield chunk
        return chunks()


def fake_client(*answers):
    models = FakeModels(answers)
    return SimpleNamespace(aio=SimpleNamespace(models=models)), models


class GeminiTest(unittest.TestCase):
    def setUp(self):
        self.env = mock.patch.dict("os.environ", {"BIC_GEMINI_MODEL": "gemini-3.8-flash", "BIC_GEMINI_USD_PER_M_INPUT": "", "BIC_GEMINI_USD_PER_M_OUTPUT": ""})
        self.env.start()

    def tearDown(self):
        self.env.stop()

    def ask(self, fake, messages):
        with mock.patch.object(gemini_vertex, "_CLIENT", fake):
            return asyncio.run(ask(system="You draw dashboards.", messages=messages, tools=TOOLS))

    def test_the_page_shows_the_name_of_the_model(self):
        self.assertEqual(gemini_vertex.label(), "Gemini 3.8 Flash")
        import agent
        with mock.patch.dict("os.environ", {"BIC_MODEL": "gemini_vertex:ask", "BIC_GEMINI_MODEL": "gemini-4-pro"}):
            self.assertEqual(agent.model_from_env(), (gemini_vertex.ask, "Gemini 4 Pro"))

    def test_a_call_then_an_answer_with_the_signature_sent_back(self):
        call = SimpleNamespace(function_call=SimpleNamespace(name="query_data", args={"metrics": ["revenue"]}), thought_signature=b"\x01signed", text=None, thought=None)
        thinking = SimpleNamespace(function_call=None, text="I think...", thought=True)
        fake, models = fake_client(response(thinking, call), response(SimpleNamespace(function_call=None, text="Revenue is up.", thought=None)))
        question = [{"role": "user", "content": "Revenue?"}]
        first = self.ask(fake, question)
        self.assertEqual(first["text"], "")   # the thinking is never shown
        self.assertEqual([(one["name"], one["arguments"]) for one in first["tool_calls"]], [("query_data", {"metrics": ["revenue"]})])
        self.assertEqual(signature_of(first["tool_calls"][0]["id"]), b"\x01signed")
        request = models.requests[0]
        self.assertEqual(request["model"], "gemini-3.8-flash")
        self.assertEqual(request["config"].system_instruction, "You draw dashboards.")
        self.assertEqual(request["config"].tools[0].function_declarations[0].name, "query_data")
        self.assertTrue(request["config"].automatic_function_calling.disable)
        # the loop keeps the call as the package does, the page sends it back, the signature goes back to Gemini
        reply = package_reply_of(first)
        history = checked_history([*question, {"role": "assistant", "content": reply["text"], "tool_calls": reply["tool_calls"]},
                                   {"role": "tool", "tool_call_id": reply["tool_calls"][0]["id"], "name": "query_data", "content": "3 rows", "is_error": False}])
        second = self.ask(fake, history)
        self.assertEqual((second["text"], second["tool_calls"]), ("Revenue is up.", []))
        contents = models.requests[1]["contents"]
        self.assertEqual([content.role for content in contents], ["user", "model", "user"])
        self.assertEqual(contents[1].parts[0].function_call.name, "query_data")
        self.assertEqual(contents[1].parts[0].thought_signature, b"\x01signed")
        self.assertEqual(contents[2].parts[0].function_response.response, {"output": "3 rows"})

    def test_the_results_of_several_calls_answer_at_once(self):
        contents = contents_of([
            {"role": "user", "content": "Two things"},
            {"role": "assistant", "content": "Reading", "tool_calls": [{"id": call_id(0, b"s"), "name": "a", "arguments": {}}, {"id": "g1", "name": "b", "arguments": {}}]},
            {"role": "tool", "tool_call_id": "g0", "name": "a", "content": "ok", "is_error": False},
            {"role": "tool", "tool_call_id": "g1", "name": "b", "content": "refused", "is_error": True},
        ])
        self.assertEqual([content["role"] for content in contents], ["user", "model", "user"])
        self.assertEqual(contents[1]["parts"][0], {"text": "Reading"})
        self.assertNotIn("thought_signature", contents[1]["parts"][2])
        self.assertEqual([part["function_response"]["response"] for part in contents[2]["parts"]], [{"output": "ok"}, {"error": "refused"}])
        self.assertIsNone(signature_of("g1"))
        self.assertIsNone(signature_of("call_0"))
        self.assertIsNone(signature_of("g0.%%%"))

    def test_the_cost_counts_against_the_daily_cap(self):
        fake, _ = fake_client(response(SimpleNamespace(function_call=None, text="Hi", thought=None), prompt=1_000_000, output=100_000, thoughts=100_000))
        reply = self.ask(fake, [{"role": "user", "content": "Hi"}])
        # 1M input at $1.50, 200k output (answer and thinking) at $7.50
        self.assertEqual(reply["usage"], {"input_tokens": 1_000_000, "output_tokens": 200_000, "cost_usd": 3.0})
        usage = Usage(Path(self._tmp()), limits={"daily_spend_usd": 5})
        self.assertEqual(usage.cost_of(reply), 3.0)
        with mock.patch.dict("os.environ", {"BIC_GEMINI_USD_PER_M_INPUT": "0.75", "BIC_GEMINI_USD_PER_M_OUTPUT": "3.75"}):
            self.assertEqual(gemini_vertex.usage_of(SimpleNamespace(prompt_token_count=1_000_000, candidates_token_count=0))["cost_usd"], 0.75)

    def _tmp(self) -> str:
        import tempfile

        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        return folder.name

    def test_a_refusal_turns_the_assistant_off(self):
        for code, words in ((403, "may not call its model"), (404, "not available"), (429, "busy")):
            fake, _ = fake_client(errors.ClientError(code, {"error": {"message": "refused", "status": "X"}}))
            with self.assertRaises(ModelUnavailable) as caught:
                self.ask(fake, [{"role": "user", "content": "Hi"}])
            self.assertIn(words, str(caught.exception))
            self.assertIsInstance(caught.exception, LookupError)   # /api/ask answers 404 with that message
        fake, _ = fake_client(errors.ServerError(500, {"error": {"message": "boom", "status": "INTERNAL"}}))
        with self.assertRaises(errors.ServerError):
            self.ask(fake, [{"role": "user", "content": "Hi"}])

    def test_no_credentials_turns_it_off(self):
        class DefaultCredentialsError(Exception):
            pass

        with mock.patch.object(gemini_vertex, "_CLIENT", None), mock.patch.object(gemini_vertex, "client", side_effect=DefaultCredentialsError("none")):
            with self.assertRaises(ModelUnavailable):
                asyncio.run(ask(system="", messages=[{"role": "user", "content": "Hi"}], tools=[]))

    def stream(self, fake, messages):
        async def read():
            return [chunk async for chunk in gemini_vertex.stream(system="You draw dashboards.", messages=messages, tools=TOOLS)]
        with mock.patch.object(gemini_vertex, "_CLIENT", fake):
            return asyncio.run(read())

    def test_the_stream_gives_the_thinking_and_the_text_as_they_come(self):
        part = lambda **values: SimpleNamespace(**{"function_call": None, "text": None, "thought": None, **values})  # noqa: E731
        chunk = lambda *parts, **usage: SimpleNamespace(candidates=[SimpleNamespace(content=SimpleNamespace(parts=list(parts)))],  # noqa: E731
                                                        usage_metadata=SimpleNamespace(**usage) if usage else None)
        call = part(function_call=SimpleNamespace(name="query_data", args={"metrics": ["revenue"]}), thought_signature=b"\x01signed")
        fake, models = fake_client([chunk(part(text="Revenue, ", thought=True)), chunk(part(text="by month.", thought=True)), chunk(part(text="Reading ")),
                                    chunk(part(text="it."), call, prompt_token_count=1_000_000, candidates_token_count=100_000, thoughts_token_count=100_000)])
        chunks = self.stream(fake, [{"role": "user", "content": "Revenue?"}])
        self.assertEqual(chunks[:4], [{"thinking": "Revenue, "}, {"thinking": "by month."}, {"text": "Reading "}, {"text": "it."}])
        last = chunks[4]
        self.assertEqual([(one["name"], signature_of(one["id"])) for one in last["tool_calls"]], [("query_data", b"\x01signed")])
        self.assertEqual(last["usage"], {"input_tokens": 1_000_000, "output_tokens": 200_000, "cost_usd": 3.0})
        self.assertTrue(models.requests[0]["config"].thinking_config.include_thoughts)
        self.assertIs(gemini_vertex.ask.stream, gemini_vertex.stream)   # BIC_MODEL=gemini_vertex:ask streams
        # A refusal, as the call starts or as it streams, turns the assistant off
        for refused in (errors.ClientError(429, {"error": {"message": "busy", "status": "X"}}), [chunk(part(text="Half")), errors.ClientError(403, {"error": {"message": "no", "status": "X"}})]):
            fake, _ = fake_client(refused)
            with self.assertRaises(ModelUnavailable):
                self.stream(fake, [{"role": "user", "content": "Hi"}])

    def test_the_client_is_vertex_ai(self):
        with mock.patch.object(gemini_vertex, "_CLIENT", None), mock.patch("google.genai.Client") as made, \
                mock.patch.dict("os.environ", {"BIC_GEMINI_PROJECT": "p", "BIC_GEMINI_LOCATION": "global"}):
            gemini_vertex.client()
        made.assert_called_once_with(vertexai=True, project="p", location="global")


if __name__ == "__main__":
    unittest.main()
