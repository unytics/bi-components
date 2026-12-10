"""What pyproject.toml cannot say: the version, and the files of the repository the package carries.

- The version is the one of the package.json of the repository: one number for npm and PyPI.
- `bi_components.streamlit` shows dashboards without a CDN: dist/bi-components.js, dist/bi-components-host.js
  and the libraries bi-components.js loads from its folder (dist/echarts.js, dist/ssf.js: src/libraries.js), with
  layout.css, Inter (inter.woff2, its licence) and conversation.css, are copied into the package
  (src/bi_components/frontend/), where Streamlit serves them. `validate_dashboard` reads its rules from
  dist/bi-components.manifest.json, and `components_reference` gives dist/components-reference.txt for a prompt:
  both are copied there too. The build fails when dist/ is missing: run `npm ci && npm run build` at the root first.
- The JSON Schemas of the contract, schema/*.schema.json, are copied into src/bi_components/schema/, where
  `bi_components.contract.schema()` reads them.

A source distribution holds the copied files and its own version (PKG-INFO): it builds without the repository.

setuptools is imported at the bottom, when the file runs as a build: pip then provides it (pyproject.toml,
`[build-system]`). An ordinary Python 3.12+ does not have it, and the tests import this file to call the two
functions below.
"""

import json
import shutil
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPOSITORY = HERE.parent
FRONTEND = HERE / "src" / "bi_components" / "frontend"
# The files of bi_components/streamlit.py; components-reference.txt, the reference of the tags for a prompt
# (`components_reference`, bi_components/conversation.py); bi-components.manifest.json, the tags and attributes `validate_dashboard` checks
BUILT_FILES = ("bi-components.js", "bi-components-host.js", "echarts.js", "ssf.js", "layout.css", "inter.woff2", "inter-LICENSE.txt", "conversation.css", "components-reference.txt", "bi-components.manifest.json")
SCHEMAS = HERE / "src" / "bi_components" / "schema"
SCHEMA_FILES = ("query-spec.schema.json", "answer.schema.json")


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


def copy_schemas() -> None:
    if not in_repository():
        missing = [name for name in SCHEMA_FILES if not (SCHEMAS / name).is_file()]
        if missing:
            raise SystemExit(f"This source distribution is incomplete: {', '.join(missing)} missing in {SCHEMAS}")
        return
    SCHEMAS.mkdir(exist_ok=True)
    for name in SCHEMA_FILES:
        shutil.copyfile(REPOSITORY / "schema" / name, SCHEMAS / name)


if __name__ == "__main__":  # how setuptools runs this file, for a wheel, a source distribution or an editable install
    from setuptools import setup

    copy_built_files()
    copy_schemas()
    setup(version=version())
