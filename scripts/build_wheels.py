"""Builds the Python package, all its wheels on this one machine, and checks them (.github/workflows/wheels.yml).

    npm ci && npm run build && node scripts/build_renderer.mjs --targets
    python scripts/build_wheels.py wheelhouse
    python scripts/build_wheels.py wheelhouse --pure     # the source distribution and the pure wheel only, after
                                                         # node scripts/build_renderer.mjs (no executable)

Writes into the folder given: the source distribution and the pure wheel (BIC_RENDERER=js: the bundle, run by the
system's node), then one wheel per target of build/renderer/targets.json (BIC_RENDERER=bin: the executable of that
platform, the wheel retagged with `python -m wheel tags`). Needs `build` and `wheel` (pip install build wheel).

Then fails when a wheel is over 95 MB (PyPI takes 100 MB per file), lacks a built file of the library, or when a
platform wheel differs from the pure wheel in anything but its renderer: the same files with the same bytes, except
bi_components/_bin/bic-render.cjs (pure) and bi_components/_bin/bic-render or bic-render.exe (that platform, the very
bytes built for it), and the RECORD and WHEEL of .dist-info (the hashes and the tag). What a platform wheel carries
is then the pure wheel and an official Node with the bundle inside, nothing else.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PYTHON = ROOT / "python"
RENDERER = ROOT / "build" / "renderer"
LIMIT = 95_000_000
# The library at the version of the package (static_dir(), the Streamlit component), its manifest and reference
FRONTEND = {"bi-components.js", "bi-components-host.js", "echarts.js", "ssf.js", "bi-components-outputs.js", "layout.css", "inter.woff2", "conversation.css", "chat.css", "bi-components-chat.js", "bi-components.manifest.json", "components-reference.txt", "dashboard_component.js"}
RENDERERS = {"bi_components/_bin/bic-render.cjs", "bi_components/_bin/bic-render", "bi_components/_bin/bic-render.exe"}


def build(out: Path, renderer: str, *args: str, tag: str | None = None) -> Path:
    """One build of python/, from a clean tree (setuptools keeps python/build/ between builds, renderer included), into
    out/, the wheel retagged to the platform `tag` first: built, it is named as the pure wheel."""
    for leftover in (PYTHON / "build", PYTHON / "src" / "bi_components.egg-info", PYTHON / "src" / "bi_components" / "_bin"):
        shutil.rmtree(leftover, ignore_errors=True)
    staging = out / ".staging"
    shutil.rmtree(staging, ignore_errors=True)
    subprocess.run([sys.executable, "-m", "build", *args, "--outdir", str(staging), str(PYTHON)], check=True, env={**os.environ, "BIC_RENDERER": renderer})
    if tag:
        for built in staging.glob("*.whl"):
            subprocess.run([sys.executable, "-m", "wheel", "tags", "--remove", "--platform-tag", tag, str(built)], check=True)
    wheel = None
    for built in staging.iterdir():
        shutil.move(str(built), out / built.name)
        if built.suffix == ".whl":
            wheel = out / built.name
    staging.rmdir()
    assert wheel is not None, f"no wheel in {staging}"
    return wheel


def place_executable(executable: Path) -> None:
    """The executable of one target where setup.py takes it (build/renderer/bic-render or bic-render.exe)."""
    for name in ("bic-render", "bic-render.exe"):
        (RENDERER / name).unlink(missing_ok=True)
    shutil.copy2(executable, RENDERER / executable.name)


def contents(wheel: Path) -> dict[str, bytes]:
    with zipfile.ZipFile(wheel) as archive:
        return {name: archive.read(name) for name in archive.namelist() if not name.endswith("/")}


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:16]


def check(wheel: Path, pure: dict[str, bytes] | None = None, executable: Path | None = None) -> list[str]:
    errors = []
    size = wheel.stat().st_size
    print(f"{wheel.name}: {size / 1e6:.1f} MB")
    if size > LIMIT:
        errors.append(f"{wheel.name}: {size / 1e6:.1f} MB, over {LIMIT // 1_000_000} MB")
    files = contents(wheel)
    frontend = {name.split("/")[-1] for name in files if "/frontend/" in name}
    if not FRONTEND <= frontend:
        errors.append(f"{wheel.name}: no {', '.join(sorted(FRONTEND - frontend))} in bi_components/frontend/")
    if pure is None:
        return errors
    metadata = lambda name: name.endswith(".dist-info/RECORD") or name.endswith(".dist-info/WHEEL")  # noqa: E731
    mine = {name: data for name, data in files.items() if name not in RENDERERS and not metadata(name)}
    theirs = {name: data for name, data in pure.items() if name not in RENDERERS and not metadata(name)}
    for name in sorted(mine.keys() - theirs.keys()):
        errors.append(f"{wheel.name}: {name} is not in the pure wheel")
    for name in sorted(theirs.keys() - mine.keys()):
        errors.append(f"{wheel.name}: {name} of the pure wheel is missing")
    for name in sorted(mine.keys() & theirs.keys()):
        if mine[name] != theirs[name]:
            errors.append(f"{wheel.name}: {name} differs from the pure wheel ({digest(mine[name])}, not {digest(theirs[name])})")
    renderers = sorted(RENDERERS & files.keys())
    expected = f"bi_components/_bin/{executable.name}"
    if renderers != [expected]:
        errors.append(f"{wheel.name}: its renderer is {renderers}, not [{expected}]")
    elif files[expected] != executable.read_bytes():
        errors.append(f"{wheel.name}: {expected} is not the executable built for it, {executable}")
    return errors


def main(out: Path, pure_only: bool = False) -> None:
    targets = {"node": None, "targets": {}} if pure_only else json.loads((RENDERER / "targets.json").read_text(encoding="utf-8"))
    if not pure_only and (RENDERER / "bic-render.cjs").stat().st_mtime > (RENDERER / "targets.json").stat().st_mtime:
        raise SystemExit("build/renderer/bic-render.cjs is newer than the executables: run node scripts/build_renderer.mjs --targets")
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    pure_wheel = build(out, "js")
    errors = check(pure_wheel)
    pure = contents(pure_wheel)
    if "bi_components/_bin/bic-render.cjs" not in pure:
        errors.append(f"{pure_wheel.name}: no bi_components/_bin/bic-render.cjs")
    try:
        for target, built in targets["targets"].items():
            executable = RENDERER / built["executable"]
            place_executable(executable)
            wheel = build(out, "bin", "--wheel", tag=built["wheel"])
            if not wheel.name.endswith(f"-{built['wheel']}.whl"):
                errors.append(f"{wheel.name}: not tagged {built['wheel']}")
            errors += check(wheel, pure, executable)
    finally:
        for name in ("bic-render", "bic-render.exe"):
            (RENDERER / name).unlink(missing_ok=True)
        for leftover in (PYTHON / "build", PYTHON / "src" / "bi_components.egg-info", PYTHON / "src" / "bi_components" / "_bin"):
            shutil.rmtree(leftover, ignore_errors=True)
    if errors:
        raise SystemExit("\n".join(errors))
    if targets["targets"]:
        print(f"{len(targets['targets'])} platform wheels, Node {targets['node']}: each is the pure wheel and its renderer")


if __name__ == "__main__":
    arguments = sys.argv[1:]
    if len(arguments) not in (1, 2) or arguments[1:] not in ([], ["--pure"]):
        raise SystemExit("Usage: python scripts/build_wheels.py <folder> [--pure]")
    main(Path(arguments[0]).resolve(), pure_only=arguments[1:] == ["--pure"])
