"""The conformance suite (`npx bi-components test-engine`, src/conformance.js) against the engine of the package.

A tiny server answers `<source-api>` with `Engine.answer` of the DuckDB engine of a file of measures, on the orders
of the documentation (docs/examples/data/orders.csv, docs/examples/data/measures.json): the command of the
repository runs every case against it, as a team runs it against its own engine. The same cases run against the
engine of the browser in tests/e2e/run.mjs, and against small engines in tests/conformance.test.mjs.

    python3 -m unittest python/tests/test_conformance.py

Needs Node (the command) and DuckDB.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components import QueryError, MeasuresEngine  # noqa: E402

try:
    import duckdb
except ImportError:  # pragma: no cover - the tests are skipped
    duckdb = None

NODE = shutil.which("node")
DATA = ROOT / "docs" / "examples" / "data"
BIN = ROOT / "bin" / "bi-components.mjs"


def engine():
    connection = duckdb.connect(":memory:")
    connection.execute("create table orders as select * from read_csv(?)", [str(DATA / "orders.csv")])
    measures = json.loads((DATA / "measures.json").read_text())
    return MeasuresEngine({**measures, "table": "orders"}, connection)


def server(engine, seen):
    """`POST /api/queries`, answered by `engine.answer`, on a port of its own. One request at a time: one connection."""

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):  # noqa: N802 - the name http.server calls
            seen.append(dict(self.headers))
            try:
                body = engine.answer(json.loads(self.rfile.read(int(self.headers["content-length"]))), rights=None)
                status = 200
            except QueryError as error:
                body, status = {"detail": str(error)}, 400
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *args):
            pass

    httpd = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}/api/queries"


# Never a silent skip in continuous integration: there, a missing Node or DuckDB fails the test
@unittest.skipIf(NODE is None and not os.environ.get("CI"), "Node is not installed")
@unittest.skipIf(duckdb is None and not os.environ.get("CI"), "DuckDB is not installed")
class ConformanceTest(unittest.TestCase):

    def run_suite(self, engine, *args):
        seen: list[dict] = []
        httpd, url = server(engine, seen)
        try:
            result = subprocess.run([NODE, str(BIN), "test-engine", url, "--json", *args], capture_output=True, text=True, timeout=120)
        finally:
            httpd.shutdown()
            httpd.server_close()
        self.assertIn(result.returncode, (0, 1), result.stderr)
        report = json.loads(result.stdout)
        # A note is what a passing case saw and is worth a look (a variation on another base): shown, never a failure
        for case in report["results"]:
            for note in case.get("notes", []):
                print(f"{case['id']}: note: {note}", file=sys.stderr)
        return result.returncode, report, seen

    def test_the_engine_of_a_file_of_measures_passes_every_case(self):
        status, report, seen = self.run_suite(engine(), "--header", "Authorization: Bearer token")
        failed = [f"{case['id']}: {case['reason']}" for case in report["results"] if case["status"] != "pass"]
        self.assertEqual(failed, [])
        self.assertEqual(status, 0)
        self.assertEqual(report["names"], {"measure": "revenue", "dimension": "country", "comparison": "prev_period"})
        self.assertEqual([case["id"] for case in report["results"]], [
            "capabilities", "contract", "key-figure", "rows-by-dimension", "time-series", "comparison", "sort-and-limit",
            "dimension-values", "bins", "totals", "filter", "unknown-name", "failing-query-in-batch",
        ])
        reasons = {case["id"]: case["reason"] for case in report["results"]}
        self.assertRegex(reasons["comparison"], r"^prev_period on \d{4}-\d{2}-01 to \d{4}-\d{2}-\d{2}: 5 variations checked$")
        # The engine of the package computes its variations from the previous values: nothing to note
        self.assertEqual([case["notes"] for case in report["results"] if case["notes"]], [])
        # The only numeric dimension of the file, cut into bins: bin_width on its column
        self.assertRegex(reasons["bins"], r"^order_amount: \d+ bins of 10$")
        self.assertTrue(all(headers.get("Authorization") == "Bearer token" for headers in seen))

    def test_a_mistake_of_the_engine_fails_its_case(self):
        class IgnoresLimit(type(engine())):
            def query(self, spec, *, rights, options=None):
                spec = {key: value for key, value in spec.items() if key != "limit"} if isinstance(spec, dict) else spec
                return super().query(spec, rights=rights, options=options)

        right = engine()
        status, report, _ = self.run_suite(IgnoresLimit(right.measures, right.connection))
        self.assertEqual(status, 1)
        self.assertFalse(report["ok"])
        failed = {case["id"]: case["reason"] for case in report["results"] if case["status"] == "fail"}
        self.assertEqual(list(failed), ["sort-and-limit"])
        self.assertIn("more than the limit", failed["sort-and-limit"])


if __name__ == "__main__":
    unittest.main()
