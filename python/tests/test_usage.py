"""The usage of the model and the quota of a person: bi_components.usage, and the routes of the chat app."""

from __future__ import annotations

import asyncio
import datetime
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from bi_components import Caller, FileSystemUsageLog, MemoryUsageLog, ModelUsage, Policy, Quota, UsageLog  # noqa: E402
from bi_components.errors import Invalid, QuotaExceeded  # noqa: E402

try:
    from bi_components.agent import Agent
    from bi_components.chat import create_chat_app
    from starlette.testclient import TestClient
except ImportError:  # pragma: no cover - the tests are skipped
    Agent = None


class QuotaTest(unittest.TestCase):
    def test_the_percentage_and_the_refusal(self):
        self.assertEqual([Quota(used, 200).percent for used in (0, 1, 199.9, 200, 900)], [0, 0, 99, 100, 100])
        self.assertTrue(Quota(0, 0).exceeded)
        Quota(199, 200).check()
        with self.assertRaisesRegex(QuotaExceeded, "all of your quota: it starts again on 2027-01-01"):
            Quota(200, 200, "2027-01-01T00:00:00Z").check()
        with self.assertRaisesRegex(QuotaExceeded, "^Ask Ana$"):
            Quota(200, 200, message="Ask Ana").check()
        self.assertEqual(Quota(50, 200, datetime.date(2027, 1, 1)).to_dict(), {"percent": 25, "exceeded": False, "resets_at": "2027-01-01"})
        for wrong in ((-1, 2), ("1", 2), (True, 2), (1, float("inf")), (1, 2, "soon"), (1, 2, datetime.datetime(2027, 1, 1)), (1, 2, "2027-01-01T00:00")):
            self.assertRaises(TypeError, lambda: Quota(*wrong))


class LogTest(unittest.TestCase):
    def test_a_folder_keeps_a_file_per_month(self):
        with tempfile.TemporaryDirectory() as folder:
            log = FileSystemUsageLog(Path(folder) / "usage")
            self.assertEqual(log.list("2026-12"), [])
            kept = [ModelUsage(f"2026-{month}-01T08:00:00Z", "ana", "Claude", "q1", {"input_tokens": 3}) for month in ("11", "12")]
            for one in kept:
                log.write(one)
            self.assertEqual(log.list("2026-12"), kept[1:])
            line = json.loads((Path(folder) / "usage" / "2026-12.jsonl").read_text())
            self.assertEqual(line["contract"], 2)
            self.assertRaisesRegex(Invalid, "contract 1", lambda: ModelUsage.from_dict({**line, "contract": 1}))
            self.assertRaises(ValueError, lambda: log.list("../x"))


@unittest.skipIf(Agent is None, "needs the extra chat")
class ChatTest(unittest.TestCase):
    def setUp(self):
        self.log, self.asked = MemoryUsageLog(), []

        class Month(Policy):
            def chat_quota(policy, person):
                if person.user is None:
                    return None
                return Quota(sum(one.usage.get("tokens", 0) for one in self.log.records if one.person == person.user), 100, "2027-01-01")

        def ask(*, system, messages, tools):
            self.asked.append(messages)
            return {"text": "Hello", "usage": {"tokens": 60}}

        self.user = "ana"
        self.model, self.policy = ask, Month()

    def client(self, model=None, log=None):
        class Nothing:
            def query(self, spec, *, rights):
                raise ValueError

            def capabilities(self):
                return {"contract": 2}

        app = create_chat_app(Nothing(), {"Claude": model or self.model}, caller=lambda _request: Caller(rights=None, user=self.user, policy=self.policy, usage=log or self.log))
        return TestClient(app)

    def ask(self, client, **headers):
        return client.post("/api/ask", json={"contract": 2, "question": "Hi"}, headers=headers)

    def test_a_question_is_counted_shown_then_refused(self):
        client = self.client()
        quota = lambda: client.get("/api/quota").json()
        self.assertEqual(quota(), {"contract": 2, "quota": {"percent": 0, "exceeded": False, "resets_at": "2027-01-01"}})
        self.assertEqual(self.ask(client).status_code, 200)
        self.assertEqual(quota()["quota"]["percent"], 60)
        self.assertEqual(self.ask(client, accept="text/event-stream").status_code, 200)   # over the limit during the answer: it ends
        self.assertEqual([(one.person, one.model, one.usage) for one in self.log.records], [("ana", "Claude", {"tokens": 60})] * 2)
        self.assertEqual(len({one.question for one in self.log.records}), 2)
        self.assertTrue(quota()["quota"]["exceeded"])
        for headers in ({}, {"accept": "text/event-stream"}):
            refused = self.ask(client, **headers)
            self.assertEqual((refused.status_code, refused.json()), (429, {"detail": "You have used all of your quota: it starts again on 2027-01-01"}))
        self.assertEqual(len(self.asked), 2)   # the model was not asked
        self.user = None
        self.assertIsNone(quota()["quota"])

    def test_a_log_that_fails_does_not_stop_the_answer(self):
        class Broken(UsageLog):
            def write(self, record):
                raise OSError("disk full")

        with self.assertLogs("bi_components", "ERROR"):
            self.assertEqual(self.ask(self.client(log=Broken())).status_code, 200)

    def test_a_stream_gives_its_usage_in_several_chunks_and_a_stopped_one_counts(self):
        from fastmcp import FastMCP

        def model(**_arguments):
            raise AssertionError("streamed")

        def stream(**_arguments):
            yield {"usage": {"input_tokens": 9, "output_tokens": 0}}
            yield "Hel"
            yield {"text": "lo", "usage": {"output_tokens": 5}}

        model.stream = stream
        agent, seen = Agent(model, FastMCP("empty")), []
        question = [{"role": "user", "content": "Hi"}]
        self.assertEqual(agent.turn_sync(question, on_usage=seen.append).parts, [{"type": "text", "text": "Hello"}])
        self.assertEqual(seen, [{"input_tokens": 9, "output_tokens": 5}])

        async def stopped():
            events = agent.stream(question, on_usage=seen.append)
            await events.__anext__()
            await events.aclose()
            for _ in range(100):
                if len(seen) == 2:
                    break
                await asyncio.sleep(0.01)

        asyncio.run(stopped())
        self.assertEqual(seen[1:], [{"input_tokens": 9, "output_tokens": 0}])
        self.assertRaisesRegex(TypeError, "model_dump", lambda: Agent(lambda **_: {"text": "x", "usage": 3}, FastMCP("empty")).turn_sync(question))


if __name__ == "__main__":
    unittest.main()
