"""Builds the Python package, all its wheels on this one machine, and checks them (.github/workflows/wheels.yml).

    npm ci && npm run build && node scripts/build_renderer.mjs --targets
    python scripts/build_wheels.py wheelhouse
    python scripts/build_wheels.py wheelhouse --pure     # the source distribution and the pure wheel only, after
                                                         # node scripts/build_renderer.mjs (no executable)

Writes into the folder given: the source distribution and the pure wheel, built by `python -m build`
(BIC_RENDERER=js: the bundle, run by the system's node), then one wheel per target of build/renderer/targets.json,
made from the pure wheel: its files as they are, but bi_components/_bin/bic-render.cjs replaced by the executable of
that platform (bic-render or bic-render.exe), the tag of WHEEL and the RECORD written again. One build of the
package, then the platform wheels side by side (one thread each: compressing the executable is most of the time).
Needs `build` (pip install build).

Then fails when a wheel is over 95 MB (PyPI takes 100 MB per file), lacks a built file of the library, or when a
platform wheel differs from the pure wheel in anything but its renderer: the same files with the same bytes, except
bi_components/_bin/bic-render.cjs (pure) and bi_components/_bin/bic-render or bic-render.exe (that platform, the very
bytes built for it), and the RECORD and WHEEL of .dist-info (the hashes and the tag), and its RECORD lists every file
with its sha256 and size. What a platform wheel carries is then the pure wheel and an official Node with the bundle
inside, nothing else: so it is made, and so it is checked, after reading it back.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import shutil
import subprocess
import sys
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PYTHON = ROOT / "python"
RENDERER = ROOT / "build" / "renderer"
LIMIT = 95_000_000
# The library at the version of the package (static_dir(), the Streamlit component), its manifest and reference
FRONTEND = {"bi-components.js", "bi-components-host.js", "echarts.js", "ssf.js", "bi-components-outputs.js", "layout.css", "inter.woff2", "conversation.css", "chat.css", "bi-components-chat.js", "bi-components.manifest.json", "components-reference.txt", "dashboard_component.js"}
RENDERERS = {"bi_components/_bin/bic-render.cjs", "bi_components/_bin/bic-render", "bi_components/_bin/bic-render.exe"}


def build(out: Path) -> Path:
    """The source distribution and the pure wheel, from a clean tree (setuptools keeps python/build/ between builds,
    renderer included), into out/."""
    clean()
    staging = out / ".staging"
    shutil.rmtree(staging, ignore_errors=True)
    subprocess.run([sys.executable, "-m", "build", "--outdir", str(staging), str(PYTHON)], check=True, env={**os.environ, "BIC_RENDERER": "js"})
    wheel = None
    for built in staging.iterdir():
        shutil.move(str(built), out / built.name)
        if built.suffix == ".whl":
            wheel = out / built.name
    staging.rmdir()
    assert wheel is not None, f"no wheel in {staging}"
    return wheel


def clean() -> None:
    for leftover in (PYTHON / "build", PYTHON / "src" / "bi_components.egg-info", PYTHON / "src" / "bi_components" / "_bin"):
        shutil.rmtree(leftover, ignore_errors=True)


def record_hash(data: bytes) -> str:
    return "sha256=" + base64.urlsafe_b64encode(hashlib.sha256(data).digest()).rstrip(b"=").decode("ascii")


def platform_wheel(pure_wheel: Path, executable: Path, tag: str) -> Path:
    """The pure wheel with the executable of one platform in place of the bundle, tagged for that platform: every
    other file the same bytes (and the same date and mode), WHEEL with its tag, RECORD written again."""
    name, version, python, abi, _ = pure_wheel.stem.split("-")
    wheel = pure_wheel.with_name(f"{name}-{version}-{python}-{abi}-{tag}.whl")
    dist_info = f"{name}-{version}.dist-info"
    binary = executable.read_bytes()
    records = []
    with zipfile.ZipFile(pure_wheel) as source, zipfile.ZipFile(wheel, "w", zipfile.ZIP_DEFLATED) as target:
        for info in source.infolist():
            if info.filename == f"{dist_info}/RECORD":
                continue
            data = source.read(info)
            if info.filename == "bi_components/_bin/bic-render.cjs":
                info = zipfile.ZipInfo(f"bi_components/_bin/{executable.name}", info.date_time)
                info.external_attr = (0o100755 << 16)
                info.create_system = 3
                data = binary
            elif info.filename == f"{dist_info}/WHEEL":
                lines = data.decode("utf-8").splitlines(keepends=True)
                data = "".join(f"Tag: {python}-{abi}-{tag}\n" if line.startswith("Tag:") else line for line in lines).encode("utf-8")
            info.compress_type = zipfile.ZIP_DEFLATED
            target.writestr(info, data)
            records.append(f"{info.filename},{record_hash(data)},{len(data)}")
        record = zipfile.ZipInfo(f"{dist_info}/RECORD", source.getinfo(f"{dist_info}/RECORD").date_time)
        record.external_attr = source.getinfo(f"{dist_info}/RECORD").external_attr
        record.compress_type = zipfile.ZIP_DEFLATED
        target.writestr(record, "".join(f"{line}\n" for line in [*records, f"{dist_info}/RECORD,,"]))
    return wheel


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
    record = next((name for name in files if name.endswith(".dist-info/RECORD")), None)
    if record is None:
        errors.append(f"{wheel.name}: no RECORD")
    else:
        listed = {line.split(",")[0]: line for line in files[record].decode("utf-8").splitlines() if line}
        for name, data in files.items():
            expected = f"{name},," if name == record else f"{name},{record_hash(data)},{len(data)}"
            if listed.pop(name, None) != expected:
                errors.append(f"{wheel.name}: RECORD does not list {name} with its sha256 and size")
        for name in listed:
            errors.append(f"{wheel.name}: RECORD lists {name}, which is not in the wheel")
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
    with zipfile.ZipFile(wheel) as archive:
        mode = archive.getinfo(expected).external_attr >> 16 if expected in files else 0
    if not executable.name.endswith(".exe") and mode & 0o111 != 0o111:
        errors.append(f"{wheel.name}: {expected} is not executable ({oct(mode)})")
    wheel_tag = next((name for name in files if name.endswith(".dist-info/WHEEL")), None)
    tags = [line[len("Tag: "):] for line in files[wheel_tag].decode("utf-8").splitlines() if line.startswith("Tag: ")] if wheel_tag else []
    if tags != ["-".join(wheel.stem.split("-")[2:])]:
        errors.append(f"{wheel.name}: the tags of its WHEEL are {tags}")
    return errors


def main(out: Path, pure_only: bool = False) -> None:
    targets = {"node": None, "targets": {}} if pure_only else json.loads((RENDERER / "targets.json").read_text(encoding="utf-8"))
    if not pure_only and (RENDERER / "bic-render.cjs").stat().st_mtime > (RENDERER / "targets.json").stat().st_mtime:
        raise SystemExit("build/renderer/bic-render.cjs is newer than the executables: run node scripts/build_renderer.mjs --targets")
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    try:
        pure_wheel = build(out)
    finally:
        clean()
    errors = check(pure_wheel)
    pure = contents(pure_wheel)
    if "bi_components/_bin/bic-render.cjs" not in pure:
        raise SystemExit("\n".join([*errors, f"{pure_wheel.name}: no bi_components/_bin/bic-render.cjs"]))

    def one(built: dict[str, str]) -> list[str]:
        executable = RENDERER / built["executable"]
        wheel = platform_wheel(pure_wheel, executable, built["wheel"])
        return check(wheel, pure, executable)

    with ThreadPoolExecutor(max_workers=os.cpu_count() or 1) as pool:
        for found in pool.map(one, targets["targets"].values()):
            errors += found
    if errors:
        raise SystemExit("\n".join(errors))
    if targets["targets"]:
        print(f"{len(targets['targets'])} platform wheels, Node {targets['node']}: each is the pure wheel and its renderer")


if __name__ == "__main__":
    arguments = sys.argv[1:]
    if len(arguments) not in (1, 2) or arguments[1:] not in ([], ["--pure"]):
        raise SystemExit("Usage: python scripts/build_wheels.py <folder> [--pure]")
    main(Path(arguments[0]).resolve(), pure_only=arguments[1:] == ["--pure"])
