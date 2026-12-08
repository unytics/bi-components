"""The validator of dashboards, from Python: `validateDashboard` of the library, run by Node.js.

    from bi_components import validate_dashboard

    result = validate_dashboard(html, setup="sandbox", dictionary=model.dictionary)
    if not result["ok"]:
        print(result["errors"])        # [{"code", "line", "tag", "attribute", "message"}]

The validator is 800 lines of JavaScript that follow every tag and attribute of the manifest. A Python copy would
lag behind it, so the package runs the one it carries (`frontend/bi-components-host.js`, the file the browser
gets) with Node.js: one short process per call. Node.js 18 or later must be on the PATH, or named by
`BIC_NODE`. Without it, `validate_dashboard` raises `RuntimeError`; `Conversation(validate=...)` takes your own.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

__all__ = ["validate_dashboard", "built_file", "SETUPS"]

SETUPS = ("page", "backend", "sandbox")
PACKAGE = Path(__file__).resolve().parent
# Where the built files are: in the package once installed, in dist/ of the repository when it is used from it
PLACES = (PACKAGE / "frontend", PACKAGE.parents[2] / "dist")
TIMEOUT = 30  # seconds: loading the file takes a tenth of one

# Reads { file, html, options } on stdin, writes the result, or { exception } for wrong options
SCRIPT = """
import { pathToFileURL } from 'node:url';
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const { file, html, options } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
let result;
try {
  const { validateDashboard } = await import(pathToFileURL(file).href);
  result = validateDashboard(html, options);
}
catch (error) {
  result = { exception: String(error?.message ?? error), type: error?.name ?? 'Error' };
}
process.stdout.write(JSON.stringify(result));
"""


def built_file(name: str) -> Path:
    """A file of dist/ (`bi-components-host.js`, `components-reference.txt`): the copy in the package, or dist/."""
    for place in PLACES:
        if (place / name).is_file():
            return place / name
    raise RuntimeError(
        f"{name} is missing: bi_components was not installed from a built package. "
        "From the repository: `npm ci && npm run build`, then `pip install ./python`."
    )


def _node() -> str:
    node = os.environ.get("BIC_NODE") or shutil.which("node")
    if not node:
        raise RuntimeError(
            "validate_dashboard runs the validator of BI Components with Node.js, which is not installed here. "
            "Install Node.js 18 or later (or name it with BIC_NODE), or give Conversation your own validate(html)."
        )
    return node


def validate_dashboard(
    html: str,
    *,
    setup: str | None = None,
    dictionary: dict | None = None,
    tables: dict | None = None,
    date_columns: dict | None = None,
    capabilities: dict | None = None,
) -> dict[str, Any]:
    """`validateDashboard(html, options)` of the JavaScript API: `{"ok", "errors", "warnings"}`.

    - `setup`: "page", "backend" or "sandbox". With "sandbox", what a sandboxed frame refuses is reported.
    - `dictionary`: `{"metrics", "dimensions", "attributes", "synonyms"}`, the names the server knows
      (`Model.dictionary` of a file of measures).
    - `tables`: `{table: [columns]}` for the SQL expressions; `date_columns`: `{table: column}`.
    - `capabilities`: what the engine answers to `{"mode": "capabilities"}`.

    Wrong options raise `TypeError` or `ValueError`, with the message of the validator."""
    if setup is not None and setup not in SETUPS:
        raise ValueError(f"setup is one of {', '.join(SETUPS)}, not {setup!r}")
    options = {
        key: value
        for key, value in (("setup", setup), ("dictionary", dictionary), ("tables", tables), ("dateColumns", date_columns), ("capabilities", capabilities))
        if value is not None
    }
    request = json.dumps({"file": str(built_file("bi-components-host.js")), "html": str(html), "options": options}, default=str)
    try:
        process = subprocess.run(
            [_node(), "--input-type=module", "-e", SCRIPT],
            input=request, capture_output=True, text=True, encoding="utf-8", timeout=TIMEOUT, check=False,
        )
    except subprocess.TimeoutExpired as error:
        raise RuntimeError(f"The validator did not answer within {TIMEOUT} seconds") from error
    if process.returncode != 0:
        raise RuntimeError(f"The validator failed: {process.stderr.strip()[-2000:]}")
    result = json.loads(process.stdout)
    if "exception" in result:
        raise (TypeError if result.get("type") == "TypeError" else ValueError)(result["exception"])
    return result
