"""The library of the published site, at an address that changes with its content.

The pages of the site are written with `<script type="module" src="../../src/bi-components.js">`: with
`mkdocs serve`, they load the modules of src/ as they are, and an edit shows at once. GitHub Pages serves every
file with `cache-control: max-age=7200` and the same address from one deploy to the next: a browser could keep
an old bi-components.js, or old modules next to new ones, for two hours after a deploy. A new page then found
its tags undefined (a `<source-cube>` read by a bi-components.js from before it existed).

So `mkdocs build` and `mkdocs gh-deploy` (see on_post_build in mkdocs_hooks.py) publish the built files of dist/
in a folder named after their content, assets/bi-components/<hash>/, and point the pages there:

- `<script src=".../src/bi-components.js">` becomes `<script type="module" src=".../assets/bi-components/<hash>/bi-components.js">`:
  one file, the one the npm package ships, so no mix of modules. A module, not a classic script: the instant
  navigation of the theme puts the scripts of each new page back in the document, and a module of the same
  address runs only once;
- the page says where echarts.js, ssf.js and bi-components-outputs.js are (`<meta name="bi-components-libraries">`): the same folder;
- an import of `dist/bi-components-host.js` (the sandbox examples) takes the one of the folder (with bi-components-duckdb.js,
  which its createDuckDBEngine imports), so the frames load
  the bi-components.js next to it;
- the other scripts of the pages (`host.js`, `build/a2ui.js`) get `?v=<hash of the file>`.

The React, Vue and SvelteKit apps of the examples that the site runs (APPS: one of the two sources of each, static or
sandbox), built by Vite (scripts/build_apps.mjs) and copied into the site by mkdocs_hooks.py, bundle their code under addresses Vite names after their content. They name the folder of
bi-components.js, echarts.js and ssf.js once, in the <head> of each page (`<meta name="bi-components-libraries"
content="./bi-components/">`, a copy of dist/ made by their build; SvelteKit prerenders one page per route): in the
site, the meta names the folder of this deploy instead, and the copy goes. Their sandboxed frames load the
bi-components.js of that folder.

The Docusaurus site of the examples is built the same way (webpack), with one HTML file per page, each with the meta.
Its meta is an absolute address (`content="/bi-components/examples/docusaurus/bi-components/"`): the site changes
pages without loading them, and a relative address would be read from the next page. It stays absolute: the folder
of this deploy under the same root (`/bi-components/assets/bi-components/<hash>/`).

A page kept by a browser from an earlier deploy still names its own folder: the deploy keeps the folders of the
last deploys (KEEP), read from the published branch (BIC_KEEP_VERSIONS_FROM=gh-pages, see publish-docs.yml).

`python3 scripts/versioned_library.py site` checks a built site: no page loads src/ or dist/ any more, and every
versioned address exists.
"""

import hashlib
import posixpath
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path
from typing import Iterable

ROOT = Path(__file__).resolve().parent.parent
FOLDER = "assets/bi-components"  # in the site
# from dist/; with every library bi-components.js loads from its folder (LIBRARY_FILES of src/libraries.js)
FILES = ("bi-components.js", "bi-components-host.js", "bi-components-duckdb.js", "echarts.js", "ssf.js", "bi-components-outputs.js", "layout.css", "inter.woff2")
KEEP = 30  # folders kept, this deploy's included
LIST = "versions.txt"  # in FOLDER: the folders kept, newest first

# What the pages may name, and the file of the folder that replaces it
LIBRARY = {
    "src/bi-components.js": "bi-components.js",
    "dist/bi-components.js": "bi-components.js",
    "dist/bi-components-host.js": "bi-components-host.js",
}
LIBRARY_PATH = re.compile(r"""(["'])((?:\.{1,2}/)*(?:src/bi-components|dist/bi-components(?:-host)?)\.js)\1""")

# A real <script> element of the HTML: in a code block of a page, the tag is written &lt;script
SCRIPT = re.compile(r"<script\b([^>]*)>(.*?)</script>", re.DOTALL | re.IGNORECASE)
SRC = re.compile(r"""\bsrc=(["'])([^"']+)\1""", re.IGNORECASE)
LOCAL = re.compile(r"^(?![a-z][a-z0-9+.-]*:|//|/|#|data:)", re.IGNORECASE)  # a relative address
SKIP = ("assets/", "dist/", "src/", "schema/")  # folders of the site whose files are not rewritten
LIBRARIES_META = "bi-components-libraries"
# Pages that must load the library from the folder (checked by `check`)
# The apps of the examples (see the docstring), and the copy of dist/ each one carries. React runs its sandbox version
# (a menu of viewers shows the server applying their rights), Vue and Svelte their static one; the other sources are
# built and tested (tests.yml), not published. The addresses of the apps before they were split in two
# (examples/react/, examples/svelte/sandbox/...) redirect to these (MOVED in the Cloudflare Worker).
APPS = ("examples/react-sandbox", "examples/vue-static", "examples/svelte-static", "examples/docusaurus")
APP_LIBRARY = "bi-components"
LIBRARIES_TAG = re.compile(r"""(<meta\s+name=(["'])bi-components-libraries\2\s+content=)(["'])([^"']*)\3""", re.IGNORECASE)
EXPECTED = ("index.html", "examples/cube/index.html", "examples/conference-proposals/index.html", "examples/sales-dashboard/index.html")


def version(dist: Path) -> str:
    """The name of the folder: a hash of the files it holds."""
    digest = hashlib.sha256()
    for name in FILES:
        file = dist / name
        if not file.is_file():
            raise FileNotFoundError(f"{file} is missing: run `npm run build` before building the site")
        digest.update(name.encode() + b"\0" + file.read_bytes() + b"\0")
    return digest.hexdigest()[:12]


def _file_hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:10]


def _relative(target: str, page: str) -> str:
    """The address of `target` (a path in the site) from the file `page` (a path in the site)."""
    return posixpath.relpath(target, posixpath.dirname(page) or ".")


def _resolve(address: str, page: str) -> str | None:
    """The path in the site of a relative address written in `page`, or None for any other address."""
    if not LOCAL.match(address):
        return None
    path = address.split("?", 1)[0].split("#", 1)[0]
    return posixpath.normpath(posixpath.join(posixpath.dirname(page), path))


def _library_target(address: str, page: str, folder: str) -> str | None:
    """The address in the folder that replaces `address`, when it names the library."""
    path = _resolve(address, page)
    if path in LIBRARY:
        return _relative(f"{folder}/{LIBRARY[path]}", page)
    return None


def rewrite_html(html: str, page: str, folder: str, site: Path) -> str:
    """The page with its scripts pointed at the folder (see the docstring of the module)."""
    loads_library = False

    def script(match):
        nonlocal loads_library
        attributes, body = match.group(1), match.group(2)
        src = SRC.search(attributes)
        if src:
            address = src.group(2)
            target = _library_target(address, page, folder)
            if target:
                loads_library = loads_library or LIBRARY[_resolve(address, page)] == "bi-components.js"
                attributes = attributes[: src.start(2)] + target + attributes[src.end(2) :]
                if not re.search(r"""\btype=(["'])module\1""", attributes):
                    # A classic script would run again on each page of the instant navigation
                    attributes = re.sub(r"""\s*\btype=(["'])[^"']*\1""", "", attributes) + ' type="module"'
                attributes = re.sub(r"\s+\b(defer|async)\b(?!=)", "", attributes)  # a module is deferred already
            else:
                path = _resolve(address, page)
                if path and "?" not in address and not path.startswith(SKIP) and (site / path).is_file():
                    versioned = f"{address.split('#', 1)[0]}?v={_file_hash(site / path)}"
                    attributes = attributes[: src.start(2)] + versioned + attributes[src.end(2) :]
        else:
            body = rewrite_imports(body, page, folder)
        return f"<script{attributes}>{body}</script>"

    html = SCRIPT.sub(script, html)
    if loads_library and f'name="{LIBRARIES_META}"' not in html:
        meta = f'<meta name="{LIBRARIES_META}" content="{_relative(folder, page)}/">'
        html = html.replace("</head>", f"  {meta}\n</head>", 1)
    return html


def rewrite_imports(code: str, page: str, folder: str) -> str:
    """`import ... from '../../dist/bi-components-host.js'` -> the file of the folder."""

    def path(match):
        target = _library_target(match.group(2), page, folder)
        return f"{match.group(1)}{target}{match.group(1)}" if target else match.group(0)

    return LIBRARY_PATH.sub(path, code)


def _previous(site: Path, ref: str) -> list[str]:
    """Puts the folders of the published branch `ref` back in the site: their names, newest first."""
    try:
        archive = subprocess.run(["git", "archive", ref, FOLDER], cwd=ROOT, capture_output=True, check=True).stdout
    except (subprocess.CalledProcessError, FileNotFoundError):
        return []  # the first deploy with this folder, or no such branch
    with tempfile.TemporaryDirectory() as tmp:
        archive_file = Path(tmp) / "previous.tar"
        archive_file.write_bytes(archive)
        with tarfile.open(archive_file) as tar:
            tar.extractall(tmp, filter="data")
        previous = Path(tmp) / FOLDER
        names = (previous / LIST).read_text().split() if (previous / LIST).is_file() else []
        for name in names:
            if (previous / name).is_dir() and not (site / FOLDER / name).exists():
                shutil.copytree(previous / name, site / FOLDER / name)
    return names


def publish(site: Path, dist: Path = ROOT / "dist", keep_from: str | None = None) -> str:
    """Writes the folder of this build in the site, keeps the last ones, and rewrites the pages. Returns its name."""
    name = version(dist)
    target = site / FOLDER / name
    target.mkdir(parents=True, exist_ok=True)
    for file in FILES:
        shutil.copyfile(dist / file, target / file)

    names = [name]
    if keep_from:
        names += [previous for previous in _previous(site, keep_from) if previous != name]
    names = names[:KEEP]
    for folder in (site / FOLDER).iterdir():
        if folder.is_dir() and folder.name not in names:
            shutil.rmtree(folder)
    (site / FOLDER / LIST).write_text("\n".join(names) + "\n")

    folder = f"{FOLDER}/{name}"
    for app in APPS:
        publish_app(site, app, folder)
    # The scripts first: the `?v=` of a page is the hash of the script as published
    for suffix, rewrite in ((".js", rewrite_imports), (".html", lambda text, page, folder: rewrite_html(text, page, folder, site))):
        for file in sorted(site.rglob(f"*{suffix}")):
            page = file.relative_to(site).as_posix()
            if page.startswith(SKIP) or not file.is_file():
                continue
            text = file.read_text(encoding="utf-8")
            rewritten = rewrite(text, page, folder)
            if rewritten != text:
                file.write_text(rewritten, encoding="utf-8")
    return name


HTML_DOCUMENT = re.compile(r"<html[\s>]", re.IGNORECASE)


def _app_pages(site: Path, app: str) -> list[Path]:
    """The HTML pages of an app: index.html, and the other prerendered pages of a SvelteKit app (one per route) or
    of the Docusaurus site (revenue/index.html, 404.html). A fragment the app serves as a file, such as the
    reference dashboard of the examples in the static files of the Docusaurus site, is not a page."""
    return sorted(
        path
        for path in (site / app).rglob("*.html")
        if APP_LIBRARY not in path.relative_to(site / app).parts[:1] and HTML_DOCUMENT.search(path.read_text(encoding="utf-8"))
    )


def _app_target(content: str, app: str, page: str, folder: str) -> str:
    """What the meta of `page` names instead of the copy of dist/ of the app: the folder of this deploy."""
    if content.startswith("/"):
        # /<root>/<app>/bi-components/ -> /<root>/<folder>/
        suffix = f"/{app}/{APP_LIBRARY}/"
        if not content.endswith(suffix):
            raise ValueError(f"{page}: <meta name=\"bi-components-libraries\"> names {content}, not its copy of dist/ ({suffix})")
        return f"{content[: -len(suffix)]}/{folder}/"
    return _relative(folder, page) + "/"


def publish_app(site: Path, app: str, folder: str) -> bool:
    """Points the pages of the app at `folder`, and removes its own copy of dist/. False when the site has no such app."""
    if not (site / app / "index.html").is_file():
        return False
    shutil.rmtree(site / app / APP_LIBRARY, ignore_errors=True)
    for file in _app_pages(site, app):
        page = file.relative_to(site).as_posix()
        html = file.read_text(encoding="utf-8")
        rewritten, count = LIBRARIES_TAG.subn(
            lambda match: f"{match.group(1)}{match.group(3)}{_app_target(match.group(4), app, page, folder)}{match.group(3)}", html
        )
        if count != 1:
            raise ValueError(f"{page}: one <meta name=\"bi-components-libraries\"> expected, found {count}")
        file.write_text(rewritten, encoding="utf-8")
    return True


def check_apps(site: Path, required: bool | Iterable[str] = False) -> list[str]:
    """Each page of each app of the site names a versioned folder, and the app carries no copy of dist/.
    `required`: True when every app must be there, or the apps that must (`examples/react`...)."""
    problems = []
    required = set(APPS if required is True else required or ())
    for app in APPS:
        if not (site / app / "index.html").is_file():
            if app in required:
                problems.append(f"{app}/index.html is missing: run `npm run build:apps` before `mkdocs build`")
            continue
        for file in _app_pages(site, app):
            page = file.relative_to(site).as_posix()
            match = LIBRARIES_TAG.search(file.read_text(encoding="utf-8"))
            content = match.group(4) if match else ""
            if content.startswith("/"):
                # An absolute address (Docusaurus): the folder is the end of it, under the root of the site
                found = re.search(rf"/({re.escape(FOLDER)}/[^/]+)/$", content)
                path = found.group(1) if found else None
            else:
                path = _resolve(content, page) if match else None
            if not path or not path.startswith(FOLDER + "/") or not (site / path / "bi-components.js").is_file():
                problems.append(f"{page}: its <meta name=\"bi-components-libraries\"> does not name a versioned folder")
        if (site / app / APP_LIBRARY).exists():
            problems.append(f"{app}/{APP_LIBRARY}/: the copy of dist/ of the app is still in the site")
    return problems


def check(site: Path, apps: bool | Iterable[str] = False) -> list[str]:
    """What is wrong in a built site: a page that still loads src/ or dist/, a versioned address that is missing.
    `apps`: the apps of the examples must be in the site (the published one has them), all of them or those named."""
    problems = check_apps(site, required=apps)
    pages_with_library = set()
    for file in sorted(site.rglob("*")):
        page = file.relative_to(site).as_posix()
        if page.startswith(SKIP) or file.suffix not in (".html", ".js") or not file.is_file():
            continue
        text = file.read_text(encoding="utf-8")
        codes = []
        if file.suffix == ".html":
            for match in SCRIPT.finditer(text):
                src = SRC.search(match.group(1))
                if src:
                    path = _resolve(src.group(2), page)
                    if path is None:
                        continue
                    if path.startswith(("src/", "dist/")):
                        problems.append(f"{page}: loads {src.group(2)}, not a versioned address")
                    elif path.startswith(FOLDER + "/"):
                        pages_with_library.add(page)
                        if not (site / path).is_file():
                            problems.append(f"{page}: {src.group(2)} does not exist")
                        if 'type="module"' not in match.group(1):
                            problems.append(f"{page}: {src.group(2)} is not loaded as a module")
                else:
                    codes.append(match.group(2))
        else:
            codes.append(text)
        for code in codes:
            for match in re.finditer(r"""(?:from\s*|import\s*\(\s*)(["'])([^"']+)\1""", code):
                path = _resolve(match.group(2), page)
                if path and path.startswith(("src/", "dist/")):
                    problems.append(f"{page}: imports {match.group(2)}, not a versioned address")
                elif path and path.startswith(FOLDER + "/") and not (site / path).is_file():
                    problems.append(f"{page}: imports {match.group(2)}, which does not exist")
    for page in EXPECTED:
        if page not in pages_with_library:
            problems.append(f"{page} does not load the library from {FOLDER}/<hash>/: was the site built with `mkdocs build`?")
    return problems


if __name__ == "__main__":
    # python3 scripts/versioned_library.py site [--apps | --apps=react-sandbox,vue-static]   (the apps of the examples that must be there:
    # all of them, or those named; the Docusaurus site is built only when it or the library changes, see tests.yml)
    apps: bool | list[str] = False
    for argument in sys.argv[1:]:
        if argument == "--apps":
            apps = True
        elif argument.startswith("--apps="):
            apps = [f"examples/{name}" for name in argument.removeprefix("--apps=").split(",") if name]
            unknown = sorted(set(apps) - set(APPS))
            if unknown:
                sys.exit(f"No such app: {', '.join(unknown)} (the apps: {', '.join(APPS)})")
    arguments = [argument for argument in sys.argv[1:] if not argument.startswith("--apps")]
    site = Path(arguments[0] if arguments else "site")
    found = check(site, apps=apps)
    for problem in found:
        print(problem, file=sys.stderr)
    if found:
        sys.exit(1)
    print(f"{site}: every page loads the library from a versioned address")
