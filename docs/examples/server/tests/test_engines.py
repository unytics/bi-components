"""engines/__init__.py: LazyEngine and warm_up, the build of MetricFlow and of the dbt Semantic Layer in the background
as the server starts. No MetricFlow here: the builds are stand-ins that count their calls."""

from __future__ import annotations

import sys
import threading
import time
import unittest
from pathlib import Path

SERVER = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER))

from fastapi.testclient import TestClient  # noqa: E402

import server  # noqa: E402
from engines import Engines, LazyEngine, warm_up  # noqa: E402


class Built:
    def __init__(self, name):
        self.name = name
        self.capabilities = {"name": name}

    def query(self, spec, *, rights, options=None):
        return {"rows": [{"engine": self.name}], "meta": {}}


def slow_build(name, calls, release=None, fail=False):
    """A build that counts its calls, waits for `release` (an Event) when given, then fails or returns an engine."""
    def build():
        calls.append(name)
        if release is not None:
            assert release.wait(10)
        if fail:
            raise RuntimeError(f"{name} cannot be built")
        return Built(name)
    return build


class WarmUpTest(unittest.TestCase):
    def test_warm_up_builds_the_lazy_engines_in_a_thread_and_returns_at_once(self):
        calls, release = [], threading.Event()
        engines = (Engines().add("measures", "File", "", Built("measures"))
                   .add("metricflow", "MetricFlow", "", LazyEngine(slow_build("metricflow", calls, release)))
                   .add("dbt_sl", "dbt", "", LazyEngine(slow_build("dbt_sl", calls))))
        started = time.monotonic()
        thread = warm_up(engines)
        self.assertLess(time.monotonic() - started, 0.5)   # the build waits for release: warm_up did not
        self.assertTrue(thread.daemon)
        release.set()
        thread.join(10)
        self.assertEqual(calls, ["metricflow", "dbt_sl"])
        self.assertTrue(all(engine.built for engine in engines.running.values() if isinstance(engine, LazyEngine)))
        # Built once: the queries use the engine of the warm-up
        self.assertEqual(engines.get("metricflow")[1].query({}, rights=None)["rows"], [{"engine": "metricflow"}])
        self.assertEqual(calls, ["metricflow", "dbt_sl"])

    def test_a_query_during_the_warm_up_waits_for_the_same_build(self):
        calls, release = [], threading.Event()
        lazy = LazyEngine(slow_build("metricflow", calls, release))
        thread = warm_up(Engines().add("metricflow", "MetricFlow", "", lazy))
        while not calls:   # the warm-up is building
            time.sleep(0.01)
        answers = []
        query = threading.Thread(target=lambda: answers.append(lazy.query({}, rights=None)))
        query.start()
        time.sleep(0.1)
        self.assertEqual(answers, [])   # waiting for the build of the warm-up
        release.set()
        query.join(10)
        thread.join(10)
        self.assertEqual(answers, [{"rows": [{"engine": "metricflow"}], "meta": {}}])
        self.assertEqual(calls, ["metricflow"])   # one build, not two

    def test_a_failed_warm_up_is_logged_never_raised_and_the_others_are_built(self):
        calls = []
        broken = LazyEngine(slow_build("metricflow", calls, fail=True), "MetricFlow could not load the semantic manifest on this server")
        dbt = LazyEngine(slow_build("dbt_sl", calls))
        with self.assertLogs("bi_components", "WARNING") as logs:
            warm_up(Engines().add("metricflow", "MetricFlow", "", broken).add("dbt_sl", "dbt", "", dbt)).join(10)
        self.assertIn("Warm-up: MetricFlow could not load the semantic manifest on this server (metricflow cannot be built)", "\n".join(logs.output))
        self.assertEqual(calls, ["metricflow", "dbt_sl"])
        self.assertFalse(broken.built)
        self.assertTrue(dbt.built)
        # The query says why, as without a warm-up (and tries the build again)
        with self.assertRaisesRegex(ValueError, "MetricFlow could not load"):
            broken.query({}, rights=None)
        self.assertEqual(calls, ["metricflow", "dbt_sl", "metricflow"])

    def test_the_server_starts_the_warm_up_as_it_starts(self):
        started = []
        app = server.create_app(engine=server.engine, results=server.results, artifacts=server.artifacts, identity=server.identity,
                                on_start=lambda: started.append(True))
        self.assertEqual(started, [])
        with TestClient(app) as client:
            self.assertEqual(started, [True])
            self.assertEqual(client.get("/health").status_code, 200)
        self.assertEqual(started, [True])


if __name__ == "__main__":
    unittest.main()
