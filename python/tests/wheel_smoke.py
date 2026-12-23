"""The test of a built wheel, installed: run with `python -I` (the repository is not on the path), from any folder.

    python -I python/tests/wheel_smoke.py <repository> bin    # a platform wheel: its own executable, no Node
    python -I python/tests/wheel_smoke.py <repository> js     # the pure wheel: the bundle with the system's node

It renders tests/fixtures/outputs/weekly.html from its recorded answers and checks every file: the JSON parses, the
.eml parses with the email package and holds its images by Content-ID, the Excel file is a zip with its sheets, the
PNG images have their signature and size. Then the start-up time of the renderer (budget: 5 s for a plan, the first start of an executable included; the target is 300 ms).
"""

import io
import json
import sys
import time
import zipfile
from email import message_from_bytes, policy
from pathlib import Path

import bi_components
from bi_components import Artifact
from bi_components.outputs._api import _renderer_command as renderer_command


def main(repository: Path, kind: str) -> None:
    assert "site-packages" in bi_components.__file__ or "dist-packages" in bi_components.__file__, bi_components.__file__
    assert (Path(bi_components.__file__).parent / "py.typed").is_file(), "py.typed is not in the wheel"
    command = renderer_command()
    print("renderer:", command)
    if kind == "bin":
        assert len(command) == 1 and Path(command[0]).name in ("bic-render", "bic-render.exe"), command
    else:
        assert Path(command[-1]).name == "bic-render.cjs", command
    html = (repository / "tests/fixtures/outputs/weekly.html").read_text(encoding="utf-8")
    answers = json.loads((repository / "tests/fixtures/outputs/weekly.answers.json").read_text(encoding="utf-8"))
    start = time.monotonic()
    the_plan = Artifact(html=html).plan(today="2026-12-01")
    elapsed = time.monotonic() - start
    print(f"plan: {len(the_plan.queries)} queries in {elapsed:.2f} s")
    assert elapsed < 5, f"the renderer took {elapsed:.2f} s to plan"
    assert sorted(query.key for query in the_plan.queries) == sorted(answers["answers"])
    result = the_plan.render(answers, now="2026-12-01T07:00:00Z")
    assert result.ok, result.messages
    names = [one.name for one in result.files]
    print("files:", names)
    for one in result.files:
        if one.name.endswith(".json"):
            json.loads(one.data)
        if one.name.endswith(".png"):
            assert one.data.startswith(b"\x89PNG\r\n\x1a\n"), one.name
            assert int.from_bytes(one.data[16:20], "big") > 0
    message = message_from_bytes(result.file("email.eml").data, policy=policy.default)
    assert message["Subject"] == "Weekly sales"
    assert [part["Content-ID"] for part in message.walk() if part["Content-ID"]] == ["<chart-1@bi-components>", "<chart-2@bi-components>"]
    book = zipfile.ZipFile(io.BytesIO(result.file("weekly-sales.xlsx").data))
    assert "xl/workbook.xml" in book.namelist()
    assert result.file("countries.png").data[16:20] == (1200).to_bytes(4, "big")
    # A dashboard script: its thread has no file, whose address each system must take (Windows: a drive)
    page = '<h1 id="head">Sales</h1><output-email></output-email><script type="dashboard">document.getElementById("head").textContent = `Sales ${1 + 1}`;</script>'
    scripted = Artifact(html=page).plan(today="2026-12-01")
    assert scripted.complete and not scripted.queries, scripted
    assert b"Sales 2" in scripted.render({"contract": answers["contract"], "answers": {}}, now="2026-12-01T07:00:00Z").file("email.html").data
    print("ok")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(), sys.argv[2])
