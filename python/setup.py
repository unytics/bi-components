"""What pyproject.toml cannot say: the version, and the files of the repository the package carries.

- The version is the one of the package.json of the repository: one number for npm and PyPI.
- `bi_components.streamlit` shows dashboards without a CDN: dist/bi-components.js, dist/bi-components-host.js
  and the libraries bi-components.js loads from its folder (dist/echarts.js, dist/ssf.js,
  dist/bi-components-outputs.js: src/libraries.js), with
  layout.css, Inter (inter.woff2, its licence) and conversation.css, are copied into the package, with the chat kit
  (bi-components-chat.js, chat.css)
  (src/bi_components/frontend/), where Streamlit serves them. `Artifact.validate` reads its rules from
  dist/bi-components.manifest.json, and `HtmlPrompt` reads dist/components-reference.txt for a prompt:
  both are copied there too. The build fails when dist/ is missing: run `npm ci && npm run build` at the root first.
- The JSON Schemas of the contract, schema/*.schema.json, are copied into src/bi_components/schema/, where
  `Engine.schema()` reads them.

- The renderer of `bi_components.outputs` (scripts/build_renderer.mjs), when BIC_RENDERER says which one to carry:
  `js` copies build/renderer/bic-render.cjs into src/bi_components/_bin/ (the pure wheel: it runs with the system's
  node), `bin` copies the single executable build/renderer/bic-render (.exe) there (a package for this platform, no
  Node needed: `node scripts/build_renderer.mjs --sea`, docs/examples/server/Dockerfile). The platform wheels of PyPI
  are made from the pure wheel instead, its executable in place of the bundle (scripts/build_wheels.py).
  Unset: none, the package uses the repository's.

`python python/setup.py copy` makes the two copies only (dist/ and schema/ into src/bi_components), for the tests of a
checkout run with PYTHONPATH=python/src.

A source distribution holds the copied files and its own version (PKG-INFO): it builds without the repository.

setuptools is imported at the bottom, when the file runs as a build: pip then provides it (pyproject.toml,
`[build-system]`). An ordinary Python 3.12+ does not have it, and the tests import this file to call the two
functions below.
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPOSITORY = HERE.parent
FRONTEND = HERE / "src" / "bi_components" / "frontend"
# The files of bi_components/streamlit.py; components-reference.txt, the reference of the tags for a prompt
# (`HtmlPrompt`, bi_components/prompt.py); bi-components.manifest.json, the tags and attributes `Artifact.validate` checks
# bi-components-chat.js and chat.css: the chat kit, which `python -m bi_components chat` serves (bi_components/chat.py)
BUILT_FILES = ("bi-components.js", "bi-components-host.js", "echarts.js", "ssf.js", "bi-components-outputs.js", "layout.css", "inter.woff2", "inter-LICENSE.txt", "conversation.css", "bi-components-chat.js", "chat.css", "components-reference.txt", "bi-components.manifest.json")
SCHEMAS = HERE / "src" / "bi_components" / "schema"
SCHEMA_FILES = ("query-spec.schema.json", "answer.schema.json", "answers.schema.json")


def in_repository() -> bool:
    package = REPOSITORY / "package.json"
    return package.is_file() and json.loads(package.read_text(encoding="utf-8")).get("name") == "bi-components"


def version() -> str:
    if in_repository():
        return json.loads((REPOSITORY / "package.json").read_text(encoding="utf-8"))["version"]
    for line in (HERE / "PKG-INFO").read_text(encoding="utf-8").splitlines():  # a source distribution
        if line.startswith("Version:"):
            return line.split(":", 1)[1].strip()
    raise SystemExit("No version: build from the repository of BI Components, or from a source distribution")


def copy_built_files() -> None:
    if not in_repository():
        missing = [name for name in BUILT_FILES if not (FRONTEND / name).is_file()]
        if missing:
            raise SystemExit(f"This source distribution is incomplete: {', '.join(missing)} missing in {FRONTEND}")
        return
    for name in BUILT_FILES:
        built = REPOSITORY / "dist" / name
        if not built.is_file():
            # Never an older copy left in src/: the package would carry components of another version
            raise SystemExit(f"{built} is missing: run `npm ci && npm run build` at the root of the repository, then build again")
        shutil.copyfile(built, FRONTEND / name)


RENDERER = REPOSITORY / "build" / "renderer"
PACKAGE = HERE / "src" / "bi_components"


def copy_renderer(kind: str | None) -> None:
    """The renderer the package carries: `js`, `bin` or None (BIC_RENDERER)."""
    shutil.rmtree(PACKAGE / "_bin", ignore_errors=True)
    if not kind:
        return
    names = {"js": ["bic-render.cjs"], "bin": ["bic-render.exe", "bic-render"]}.get(kind)
    if names is None:
        raise SystemExit(f'BIC_RENDERER is "js" or "bin", not "{kind}"')
    found = next((RENDERER / name for name in names if (RENDERER / name).is_file()), None)
    if found is None:
        raise SystemExit(f"{RENDERER / names[0]} is missing: run `node scripts/build_renderer.mjs{' --sea' if kind == 'bin' else ''}` first")
    target = PACKAGE / "_bin"
    target.mkdir()
    shutil.copy2(found, target / found.name)
    (target / "__init__.py").write_text("", encoding="utf-8")


def copy_schemas() -> None:
    if not in_repository():
        missing = [name for name in SCHEMA_FILES if not (SCHEMAS / name).is_file()]
        if missing:
            raise SystemExit(f"This source distribution is incomplete: {', '.join(missing)} missing in {SCHEMAS}")
        return
    SCHEMAS.mkdir(exist_ok=True)
    for name in SCHEMA_FILES:
        shutil.copyfile(REPOSITORY / "schema" / name, SCHEMAS / name)


if __name__ == "__main__" and __import__("sys").argv[1:] == ["copy"]:
    # `python python/setup.py copy`: only the copies, from any directory, for the tests of this checkout
    # (PYTHONPATH=python/src) after `npm run build`, without building nor installing the package (scripts/check.sh)
    copy_built_files()
    copy_schemas()
elif __name__ == "__main__":  # how setuptools runs this file, for a wheel, a source distribution or an editable install
    import os

    from setuptools import setup

    copy_built_files()
    copy_schemas()
    if in_repository():
        copy_renderer(os.environ.get("BIC_RENDERER") or None)
    setup(version=version())
