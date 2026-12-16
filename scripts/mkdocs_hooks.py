"""Hooks of mkdocs (see `hooks` in mkdocs.yml).

Writes two files at the root of the site, for agents that read documentation as text (https://llmstxt.org/):

- llms.txt: the pages of the navigation, with their addresses;
- llms-full.txt: their Markdown, one page after the other.

Only the pages of the navigation: a page that no menu links to is not listed here either.

With `mkdocs build` and `mkdocs gh-deploy`, not `mkdocs serve`, also publishes the built library at an address
that changes with its content, and points the pages there (versioned_library.py). Before that, copies the apps of
the examples the site runs (versioned_library.APPS), built by `npm run build:apps`, to examples/react-sandbox/,
examples/vue-static/, examples/svelte-static/ and examples/docusaurus/: their sources are not pages (exclude_docs in
mkdocs.yml).

Spells out the codes of the examples (`2 · B`), on the cards and at the top of the example pages, under their
screenshot (example_pages.py).
"""

import json
import logging
import os
import re
import shutil
import sys
import textwrap
from pathlib import Path

from mkdocs.structure.files import File
from mkdocs.structure.toc import TableOfContents

sys.path.insert(0, str(Path(__file__).parent))
import example_pages  # noqa: E402
import versioned_library  # noqa: E402

_markdown: dict[str, str] = {}
_command: str | None = None


def on_startup(command, dirty):
    global _command
    _command = command
_sections: list[tuple[str, list]] = []


def _walk(items, trail, sections):
    """Groups the pages of the navigation under the titles that lead to them."""
    for item in items:
        if item.is_page and item.file.src_uri.endswith(".md"):
            title = " · ".join(trail) or "Main pages"
            group = next((pages for name, pages in sections if name == title), None)
            if group is None:
                group = []
                sections.append((title, group))
            group.append(item)
        elif item.is_section:
            _walk(item.children, [*trail, item.title], sections)


def on_nav(nav, config, files):
    _sections.clear()
    _markdown.clear()
    _walk(nav.items, [], _sections)
    return nav


# A line `--8<-- "path"` includes a file (pymdownx.snippets), after this hook has seen the page: the
# included text is put here, so that llms-full.txt holds it and not the directive. As pymdownx.snippets does (with
# dedent_subsections in mkdocs.yml), `path:name` includes the lines between `--8<-- [start:name]` and
# `--8<-- [end:name]`, dedented; `path:3:9` includes lines 3 to 9 (`path:3`, from line 3), dedented; a whole file
# loses its section markers.
_INCLUDE = re.compile(r'^([ \t]*)--8<--\s+"([^"]+)"[ \t]*$', re.MULTILINE)
_MARKER = re.compile(r"-+8<-+[ \t]+\[[ \t]*(start|end)[ \t]*:[ \t]*([a-z][-_0-9a-z]*)[ \t]*\]", re.IGNORECASE)
_TARGET = re.compile(r"^(.*?)(?::(\d+)(?::(\d*))?|:([a-z][-_0-9a-z]*))?$", re.IGNORECASE)


def _section(lines, name):
    """The lines between the markers of the section `name`, or None when the file has no such section."""
    kept, inside, found = [], False, False
    for line in lines:
        marker = _MARKER.search(line)
        if marker and marker.group(2) == name:
            if marker.group(1).lower() == "start":
                inside = found = True
                continue
            if inside:
                break
        elif marker:
            continue
        elif inside:
            kept.append(line)
    return kept if found else None


def _snippet(root, target):
    """The text a `--8<--` line with this target includes, or None when it cannot be found."""
    path, first, last, name = _TARGET.match(target).groups()
    file = root / path
    if not file.is_file():
        return None
    lines = file.read_text(encoding="utf-8").splitlines()
    if name:
        lines = _section(lines, name)
        if lines is None:
            return None
    elif first:
        lines = lines[max(int(first) - 1, 0):int(last) if last else None]
    else:
        return "\n".join(line for line in lines if not _MARKER.search(line))
    return textwrap.dedent("\n".join(lines))


def _with_includes(markdown, root, depth=0):
    def include(match):
        indent, target = match.groups()
        text = _snippet(root, target)
        if text is None:
            return match.group(0)
        if depth < 3:
            text = _with_includes(text, root, depth + 1)
        return "\n".join(indent + line if line else line for line in text.splitlines())

    return _INCLUDE.sub(include, markdown)


def on_page_markdown(markdown, page, config, files):
    _markdown[page.file.src_uri] = _with_includes(markdown, Path(config["config_file_path"]).parent)
    return markdown


# A page split in several keeps the ids of its former sections on links with the class `moved` (attr_list:
# `[Agent](conversation.md#agent){ #agent .moved }`): an old address (reference/python/#agent, in a docstring or a
# published README) lands on that link, and this script follows it to the section's new page.
_MOVED_SCRIPT = (
    '<script>(function(){var a=document.getElementById(decodeURIComponent(location.hash.slice(1)));'
    'if(a&&a.tagName==="A"&&a.classList.contains("moved"))location.replace(a.href)})()</script>'
)


def on_page_content(html, page, config, files):
    html = example_pages.page_content(html, page.file.src_uri, page.url)
    if 'class="moved"' in html:
        html += _MOVED_SCRIPT
    return html


def on_page_context(context, page, config, nav):
    # The sections of the examples page repeat the Examples menu, and the theme shows the table of contents inside
    # the menu (toc.integrate, which ignores `hide: toc`): the page gets none. Done here and not in front matter,
    # because the page is also the README of its folder on GitHub.
    if page.file.src_uri == "examples/README.md":
        page.toc = TableOfContents([])
    return context


# mkdocs-redirects writes a page that adds the anchor of the old address to the new one: an old address that pointed
# at a section of a merged page (guides/contract/#capabilities, now guides/query-engine/#the-contract) would go to
# #the-contract#capabilities, which matches nothing, and the browser shows the top of the page. Its script is
# rewritten here: the old anchor when the new page has a heading with that id, otherwise the anchor of the map.
_REDIRECT_SCRIPT = re.compile(
    r'<script>var anchor=window\.location\.hash\.substr\(1\);'
    r'location\.href="([^"#]*)#([^"]*)"\+\(anchor\?"#"\+anchor:""\)</script>'
)
_HEADING_ID = re.compile(r'<h[1-6][^>]*\bid="([^"]+)"')


def anchored_redirect(redirect_html, target_html):
    """The redirect page, with a script that keeps the old anchor only when the target page has that heading."""
    ids = sorted(set(_HEADING_ID.findall(target_html)))

    def script(match):
        url, fragment = match.groups()
        return (f"<script>var ids={json.dumps(ids, separators=(",", ":"))},anchor=window.location.hash.substr(1);"
                f'location.href="{url}#"+(ids.indexOf(anchor)>=0?anchor:"{fragment}")</script>')

    return _REDIRECT_SCRIPT.sub(script, redirect_html)


def _anchor_redirects(config):
    plugin = config["plugins"].get("redirects")
    if plugin is None:
        return
    for old, new in plugin.config.get("redirect_maps", {}).items():
        page, _, fragment = new.partition("#")
        if not fragment or "://" in page:
            continue
        files = [File(path, config["docs_dir"], config["site_dir"], config["use_directory_urls"]) for path in (old, page)]
        redirect, target = (Path(file.abs_dest_path) for file in files)
        if redirect.is_file() and target.is_file():
            html = anchored_redirect(redirect.read_text(encoding="utf-8"), target.read_text(encoding="utf-8"))
            redirect.write_text(html, encoding="utf-8")


def on_post_build(config):
    _anchor_redirects(config)
    site = Path(config["site_dir"])
    name, description = config["site_name"], config.get("site_description") or ""

    index = [f"# {name}", "", f"> {description}", ""]
    full = [f"# {name}", "", f"> {description}", ""]
    for title, pages in _sections:
        index += [f"## {title}", ""]
        for page in pages:
            index.append(f"- [{page.title}]({page.canonical_url})")
            text = _markdown.get(page.file.src_uri, "").strip()
            full += ["---", "", f"Page: {page.title}", f"Address: {page.canonical_url}", "", text, ""]
        index.append("")
    index += ["## Optional", "", f"- [All the pages in one file]({config['site_url']}llms-full.txt)", ""]

    (site / "llms.txt").write_text("\n".join(index), encoding="utf-8")
    (site / "llms-full.txt").write_text("\n".join(full), encoding="utf-8")

    # `mkdocs serve` keeps the modules of src/, as the pages are written: an edit shows without a build
    if _command != "serve":
        for app in versioned_library.APPS:
            built = Path(config["docs_dir"]) / app / "dist"
            if (built / "index.html").is_file():
                shutil.copytree(built, site / app, dirs_exist_ok=True)
            else:
                logging.getLogger("mkdocs.hooks").info(f"{app} is not built (npm run build:apps): the site goes without it")
        name = versioned_library.publish(site, keep_from=os.environ.get("BIC_KEEP_VERSIONS_FROM") or None)
        logging.getLogger("mkdocs.hooks").info(f"The pages load the library from {versioned_library.FOLDER}/{name}/")
