"""The generated orders never change for a past day, and the frozen figures of the recorded conversations hold.

record.py recorded the conversations of data/ on the orders up to record.UNTIL. Every frozen figure was read on a
closed period of the past: computed again today, on the orders up to yesterday, each answer must be the same, to
the last digit. This is what lets the playground show them on any later day, next to live dashboards.

    python -m pytest docs/examples/server/tests/test_recorded.py
"""

from __future__ import annotations

import asyncio
import contextlib
import datetime
import hashlib
import io
import json
import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

SERVER = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER))

from bi_components import FileSystemArtifactStore, FileSystemConversationStore  # noqa: E402
from fastmcp import Client  # noqa: E402

import demo_data  # noqa: E402
import record  # noqa: E402
from agent import Agent  # noqa: E402
from engines import Engines  # noqa: E402
from engines.duckdb import NAMED_QUERIES, ORDERS_MEASURES, PlaygroundEngine, measures_engine  # noqa: E402
from identity import DemoIdentity  # noqa: E402
from stores import artifact_store  # noqa: E402

DATA = SERVER / "data"
STATE = re.compile(r'<script type="application/json" data-bi-state="(q_[0-9a-f]{8})">(.*?)</script>')
# The orders up to 2026-12-13, as CSV lines: the same on any machine, at any date
DIGEST = "e93f7057bee29b4c1cc4ce26e6d736e5e8c9fda19ebd9b86c49c7ac3b556ee7f"


def lines(rows: list[tuple]) -> str:
    return "\n".join(",".join(str(value) for value in row) for row in rows)


def without_time(value):
    """A result without `computed_at`, which says when it was computed, not what."""
    if isinstance(value, dict):
        return {key: without_time(item) for key, item in value.items() if key != "computed_at"}
    if isinstance(value, list):
        return [without_time(item) for item in value]
    return value


class GeneratorTest(unittest.TestCase):

    def test_the_rows_of_a_day_depend_on_that_day_only(self):
        day = datetime.date(2026, 3, 14)
        self.assertEqual(demo_data.day_rows(day), demo_data.day_rows(day))
        self.assertEqual(demo_data.generate(start=day, until=day), demo_data.day_rows(day))
        self.assertTrue(demo_data.day_rows(day))

    def test_a_later_day_does_not_change_the_past(self):
        until = datetime.date(2026, 12, 13)
        past = demo_data.generate(until=until)
        later = demo_data.generate(until=until + datetime.timedelta(days=400))
        self.assertEqual(later[:len(past)], past)
        self.assertGreater(later[len(past)][0], until)
        # Byte for byte, whenever and wherever they are generated
        self.assertEqual(hashlib.sha256(lines(past).encode()).hexdigest(), DIGEST)

    def test_the_schema_of_the_file(self):
        """The columns of docs/examples/data/orders.csv, and its values: the measures and the views read both."""
        connection, file = demo_data.orders_connection(datetime.date(2026, 12, 13)), demo_data.file_orders_connection()
        describe = "select column_name, column_type from (describe orders)"
        self.assertEqual(connection.execute(describe).fetchall(), file.execute(describe).fetchall())
        for column in ("country", "category", "channel", "customer_type"):
            sql = f"select distinct {column} from orders order by 1"
            self.assertEqual(connection.execute(sql).fetchall(), file.execute(sql).fetchall(), column)
        self.assertEqual(demo_data.data_dates(connection), (demo_data.START, datetime.date(2026, 12, 13)))
        # About as many rows a year as the file
        per_year = connection.execute("select count(*) from orders where year(date) = 2025").fetchone()[0]
        self.assertTrue(2_000 < per_year < 3_000, per_year)

    def test_what_a_question_can_find(self):
        connection = demo_data.orders_connection(datetime.date(2026, 12, 13))

        def revenue(where: str) -> float:
            return connection.execute(f"select sum(revenue) from orders where {where}").fetchone()[0]

        # Black Friday, from the Friday to the Monday: far more orders than the days before
        friday = demo_data.black_friday(2026)
        self.assertEqual(friday, datetime.date(2026, 11, 27))
        promotion = revenue(f"date between '{friday}' and '{friday + datetime.timedelta(days=3)}'")
        before = revenue(f"date between '{friday - datetime.timedelta(days=4)}' and '{friday - datetime.timedelta(days=1)}'")
        self.assertGreater(promotion, 2 * before)
        # The incident of the Web checkout in September 2026: the Web drops, not the stores
        web = [revenue(f"channel = 'Web' and strftime(date, '%Y-%m') = '{month}'") for month in ("2026-08", "2026-09", "2026-10")]
        stores = [revenue(f"channel = 'Store' and strftime(date, '%Y-%m') = '{month}'") for month in ("2026-08", "2026-09", "2026-10")]
        self.assertLess(web[1], 0.8 * min(web[0], web[2]))
        self.assertGreater(stores[1], 0.9 * stores[0])
        # Seasons and growth: December above February, 2026 above 2025
        self.assertGreater(revenue("strftime(date, '%Y-%m') = '2025-12'"), 1.5 * revenue("strftime(date, '%Y-%m') = '2026-02'"))
        self.assertGreater(revenue("date between '2026-01-01' and '2026-11-30'"), revenue("date between '2025-01-01' and '2025-11-30'"))


class RecordedTest(unittest.TestCase):
    """Each frozen result of data/conversations, computed again on the orders up to yesterday, by the same tools."""

    @classmethod
    def setUpClass(cls):
        orders = demo_data.orders_connection()   # up to yesterday, the real one
        engines = (Engines().add("measures", "File of measures", "", measures_engine(orders))
                   .add("explore", "Exploration (views)", "", PlaygroundEngine(orders, ORDERS_MEASURES, named_queries=NAMED_QUERIES, max_rows=10_000)))
        # The key of record.py: the results get the names they were recorded with
        cls.agent = Agent(engines=engines, identity=DemoIdentity(), artifacts=artifact_store("test-recorded"),
                          result_secret=record.RESULT_SECRET)
        store = FileSystemConversationStore(DATA / "conversations")
        cls.conversations = [store.get(summary.id) for summary in store.list()]

    def answer(self, engine: str | None, arguments: dict) -> tuple[str, dict | None]:
        """What query_data answers today, and the whole result it keeps."""
        async def call():
            async with Client(self.agent.tools(engine, record.PROFILE)) as client:
                return (await client.call_tool("query_data", arguments, raise_on_error=False)).content[0].text
        text = asyncio.run(call())
        name = re.search(r'"id": "(q_[0-9a-f]{8})"', text)
        # The stores keep the key of the rights (engine.rights_key), not the rights
        key = self.agent.engines.get(engine)[1].rights_key(self.agent.identity.rights(record.PROFILE))
        kept = next((store.get(name[1], rights_key=key) for store in self.agent.results.values() if name and store.get(name[1], rights_key=key)), None)
        return text, kept

    def test_the_recordings_are_there(self):
        self.assertEqual([conversation.id for conversation in self.conversations], [conversation["id"] for conversation in record.CONVERSATIONS])
        artifacts = FileSystemArtifactStore(DATA / "artifacts")
        for conversation in self.conversations:
            for link in conversation.artifacts:
                self.assertIsNotNone(artifacts.get(link["id"], link["version"]), conversation.id)

    def test_every_frozen_answer_is_the_same_today(self):
        checked = 0
        for conversation in self.conversations:
            engine = conversation.metadata.get("engine")
            history = conversation.metadata["history"]
            results = {message["tool_call_id"]: message for message in history if message["role"] == "tool"}
            kept: dict[str, dict] = {}
            for message in history:
                for call in message.get("tool_calls", []) if message["role"] == "assistant" else []:
                    if call["name"] != "query_data":
                        continue
                    recorded = results[call["id"]]
                    with self.subTest(conversation=conversation.id, query=json.dumps(call["arguments"])[:100]):
                        text, entry = self.answer(engine, call["arguments"])
                        if recorded["is_error"]:   # a refusal (the invented measure) is refused again, the same way
                            self.assertEqual(text, recorded["content"])
                            continue
                        today, then = (json.loads(content.split("\n")[0]) for content in (text, recorded["content"]))
                        # The same figures, under the same name (the key of record.py): the visuals cite it
                        self.assertEqual(without_time(today), without_time(then))
                        kept[then["id"]] = entry
                        checked += 1
            # Each visual: the rows it holds are those computed today
            for message in conversation.messages:
                for part in message.get("parts", []):
                    if part["type"] != "visual":
                        continue
                    for name, entry in STATE.findall(part["html"]):
                        with self.subTest(conversation=conversation.id, visual=name):
                            self.assertEqual(without_time(json.loads(entry)), without_time(kept[name]))
        self.assertGreaterEqual(checked, 7)


class RegenerationTest(unittest.TestCase):
    """record.py run twice writes the same bytes: fixed ids, times and names of the results, and the artifacts it did
    not change keep their library_version. Run on a copy of data/: the files of the repository are not touched. (By
    hand: run record.py twice, `git status` stays clean after the second run.)"""

    def test_a_second_run_writes_the_same_files(self):
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder)
            for name in ("conversations", "artifacts"):
                shutil.copytree(DATA / name, out / name)
            with contextlib.redirect_stdout(io.StringIO()):
                record.main(out)
                first = files(out)
                record.main(out)
            self.assertEqual(files(out), first)
            self.assertEqual(len([path for path in first if path.startswith("conversations/") and "/." not in path]), len(record.CONVERSATIONS))


def files(folder: Path) -> dict[str, bytes]:
    return {path.relative_to(folder).as_posix(): path.read_bytes() for path in sorted(folder.rglob("*")) if path.is_file()}


if __name__ == "__main__":
    unittest.main()
