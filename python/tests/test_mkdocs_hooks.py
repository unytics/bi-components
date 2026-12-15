"""scripts/mkdocs_hooks.py: llms-full.txt holds the text a `--8<--` line includes, whole file, section or lines,
as pymdownx.snippets shows it on the page, and not the directive; an old address with an anchor leads to that
section of the merged page when it has one."""

import json
import re
import sys
import tempfile
import types
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if sys.version_info < (3, 12):  # the hooks of the site run in the build of the docs, on a recent Python only
    raise unittest.SkipTest("scripts/mkdocs_hooks.py is written for Python 3.12 or later")
sys.path.insert(0, str(ROOT / "scripts"))

# The hooks import mkdocs, which the Python tests do not install: the names they use are enough here
try:
    import mkdocs.structure.files  # noqa: F401
    import mkdocs.structure.toc  # noqa: F401
except ImportError:
    for name in ("mkdocs", "mkdocs.structure", "mkdocs.structure.files", "mkdocs.structure.toc"):
        sys.modules[name] = types.ModuleType(name)
    sys.modules["mkdocs.structure.files"].File = object
    sys.modules["mkdocs.structure.toc"].TableOfContents = list

import mkdocs_hooks  # noqa: E402

SOURCE = """\
<html>
  <!-- --8<-- [start:cards] (a part shown by a page) -->
  <div>
    <score-card measure="revenue"></score-card>
  </div>
  <!-- --8<-- [end:cards] -->
  // --8<-- [start:other]
  other
  // --8<-- [end:other]
</html>
"""


class IncludesTest(unittest.TestCase):
    def include(self, page: str) -> str:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "docs").mkdir()
            (root / "docs/page.html").write_text(SOURCE)
            (root / "docs/part.md").write_text('Before.\n\n--8<-- "docs/page.html:other"\n')
            return mkdocs_hooks._with_includes(page, root)

    def test_a_section_is_included_dedented_without_its_markers(self):
        text = self.include('```html\n--8<-- "docs/page.html:cards"\n```')
        self.assertEqual(text, '```html\n<div>\n  <score-card measure="revenue"></score-card>\n</div>\n```')

    def test_lines_are_included_dedented(self):
        self.assertEqual(self.include('--8<-- "docs/page.html:3:5"'), '<div>\n  <score-card measure="revenue"></score-card>\n</div>')
        self.assertEqual(self.include('--8<-- "docs/page.html:10"'), "</html>")

    def test_a_whole_file_loses_its_section_markers(self):
        text = self.include('--8<-- "docs/page.html"')
        self.assertNotIn("8<--", text)
        self.assertIn('<score-card measure="revenue"></score-card>', text)
        self.assertIn("other", text)

    def test_the_indent_of_the_directive_is_kept(self):
        self.assertEqual(self.include('    --8<-- "docs/page.html:other"'), "    other")

    def test_an_included_page_has_its_own_includes(self):
        self.assertEqual(self.include('--8<-- "docs/part.md"'), "Before.\n\nother")

    def test_a_missing_file_or_section_keeps_the_line(self):
        for line in ('--8<-- "docs/nothing.html"', '--8<-- "docs/page.html:nothing"'):
            self.assertEqual(self.include(line), line)


# What mkdocs-redirects writes for `guides/contract.md: guides/query-engine.md#the-contract`
REDIRECT = """<head>
    <link rel="canonical" href="../query-engine/#the-contract">
    <script>var anchor=window.location.hash.substr(1);location.href="../query-engine/#the-contract"+(anchor?"#"+anchor:"")</script>
    <meta http-equiv="refresh" content="0; url=../query-engine/#the-contract">
</head>"""

TARGET = '<h1 id="your-measures-engine">Engine</h1><h2 id="the-contract">The contract</h2><h3 id="capabilities">Capabilities</h3>'


class RedirectAnchorsTest(unittest.TestCase):
    def go(self, html: str, anchor: str) -> str:
        """Where the script of the redirect page sends a browser that came with this anchor."""
        ids = json.loads(re.search(r"var ids=(\[[^\]]*\])", html).group(1))
        url, fragment = re.search(r'location\.href="([^"]*)#"\+\(ids\.indexOf\(anchor\)>=0\?anchor:"([^"]*)"\)', html).groups()
        return f"{url}#{anchor if anchor in ids else fragment}"

    def test_the_old_anchor_is_kept_when_the_page_has_that_heading(self):
        html = mkdocs_hooks.anchored_redirect(REDIRECT, TARGET)
        self.assertEqual(self.go(html, "capabilities"), "../query-engine/#capabilities")

    def test_otherwise_the_anchor_of_the_map(self):
        html = mkdocs_hooks.anchored_redirect(REDIRECT, TARGET)
        self.assertEqual(self.go(html, "a-section-that-went"), "../query-engine/#the-contract")
        self.assertEqual(self.go(html, ""), "../query-engine/#the-contract")

    def test_the_refresh_without_script_is_unchanged(self):
        html = mkdocs_hooks.anchored_redirect(REDIRECT, TARGET)
        self.assertIn('content="0; url=../query-engine/#the-contract"', html)
        self.assertNotIn('+(anchor?"#"+anchor:"")', html)

    def test_the_page_of_the_installed_plugin_is_recognised(self):
        try:
            from mkdocs_redirects.plugin import HTML_TEMPLATE
        except ImportError:
            self.skipTest("mkdocs-redirects is not installed")
        page = HTML_TEMPLATE.format(url="../query-engine/#the-contract")
        self.assertEqual(self.go(mkdocs_hooks.anchored_redirect(page, TARGET), "capabilities"), "../query-engine/#capabilities")

    def test_a_redirect_without_anchor_is_unchanged(self):
        plain = REDIRECT.replace("#the-contract", "")
        self.assertEqual(mkdocs_hooks.anchored_redirect(plain, TARGET), plain)


if __name__ == "__main__":
    unittest.main()
