"""scripts/versioned_library.py and the React, Vue, SvelteKit and Docusaurus apps of the examples: in the site, an app names the versioned
folder of the library, and its own copy of dist/ goes."""

import re
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

import versioned_library  # noqa: E402

INDEX = """<!doctype html>
<html><head>
  <meta name="bi-components-libraries" content="./bi-components/">
  <script type="module" crossorigin src="./assets/index-abc.js"></script>
</head><body><div id="root"></div></body></html>
"""


class AppsTest(unittest.TestCase):
    def site(self, tmp: str) -> Path:
        site = Path(tmp)
        folder = site / versioned_library.FOLDER / "0123456789ab"
        folder.mkdir(parents=True)
        (folder / "bi-components.js").write_text("")
        app = site / "examples/react-sandbox"
        (app / "bi-components").mkdir(parents=True)
        (app / "bi-components/bi-components.js").write_text("")
        (app / "index.html").write_text(INDEX)
        return site

    def test_the_app_names_the_versioned_folder_and_loses_its_copy(self):
        with tempfile.TemporaryDirectory() as tmp:
            site = self.site(tmp)
            self.assertNotEqual(versioned_library.check_apps(site), [])
            self.assertTrue(versioned_library.publish_app(site, "examples/react-sandbox", f"{versioned_library.FOLDER}/0123456789ab"))
            html = (site / "examples/react-sandbox/index.html").read_text()
            self.assertIn('content="../../assets/bi-components/0123456789ab/"', html)
            self.assertFalse((site / "examples/react-sandbox/bi-components").exists())
            self.assertEqual(versioned_library.check_apps(site), [])

    def test_a_fragment_the_app_serves_as_a_file_is_not_a_page(self):
        with tempfile.TemporaryDirectory() as tmp:
            site = self.site(tmp)
            fragment = "<!-- The reference dashboard -->\n<dashboard-layout><bar-chart measure=\"revenue\"></bar-chart></dashboard-layout>\n"
            (site / "examples/react-sandbox/dashboard.html").write_text(fragment)
            self.assertTrue(versioned_library.publish_app(site, "examples/react-sandbox", f"{versioned_library.FOLDER}/0123456789ab"))
            self.assertEqual((site / "examples/react-sandbox/dashboard.html").read_text(), fragment)
            self.assertEqual(versioned_library.check_apps(site), [])

    def test_each_prerendered_page_of_an_app_names_the_folder_from_where_it_is(self):
        with tempfile.TemporaryDirectory() as tmp:
            site = self.site(tmp)
            app = site / "examples/svelte-static"
            (app / "bi-components").mkdir(parents=True)
            (app / "bi-components/bi-components.js").write_text("")
            (app / "index.html").write_text(INDEX)
            (app / "about").mkdir()
            (app / "about/index.html").write_text(INDEX.replace("./bi-components/", "../bi-components/"))
            self.assertTrue(versioned_library.publish_app(site, "examples/svelte-static", f"{versioned_library.FOLDER}/0123456789ab"))
            self.assertIn('content="../../assets/bi-components/0123456789ab/"', (app / "index.html").read_text())
            self.assertIn('content="../../../assets/bi-components/0123456789ab/"', (app / "about/index.html").read_text())
            self.assertFalse((app / "bi-components").exists())
            self.assertEqual([problem for problem in versioned_library.check_apps(site) if "svelte" in problem], [])
            # A page left with the copy's address is reported
            (app / "about/index.html").write_text(INDEX.replace("./bi-components/", "../bi-components/"))
            self.assertEqual([problem for problem in versioned_library.check_apps(site) if "svelte" in problem], ["examples/svelte-static/about/index.html: its <meta name=\"bi-components-libraries\"> does not name a versioned folder"])

    def test_a_missing_app_is_a_problem_only_when_required(self):
        with tempfile.TemporaryDirectory() as tmp:
            site = Path(tmp)
            self.assertFalse(versioned_library.publish_app(site, "examples/vue-static", "assets/bi-components/x"))
            self.assertEqual(versioned_library.check_apps(site), [])
            self.assertEqual(len(versioned_library.check_apps(site, required=True)), len(versioned_library.APPS))
            # The Docusaurus site is built only when it or the library changes: the others can be required without it
            self.assertEqual(versioned_library.check_apps(site, required=["examples/vue-static"]), ["examples/vue-static/index.html is missing: run `npm run build:apps` before `mkdocs build`"])

    def test_an_app_without_the_meta_is_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            site = self.site(tmp)
            (site / "examples/react-sandbox/index.html").write_text("<html><head></head></html>")
            with self.assertRaises(ValueError):
                versioned_library.publish_app(site, "examples/react-sandbox", "assets/bi-components/0123456789ab")

    def test_each_page_of_a_docusaurus_site_names_the_folder_by_an_absolute_address(self):
        # The site changes pages without loading them: the meta of the first page stays, and must hold on every page
        with tempfile.TemporaryDirectory() as tmp:
            site = self.site(tmp)
            app = site / "examples/docusaurus"
            (app / "bi-components").mkdir(parents=True)
            page = '<html><head><meta name="bi-components-libraries" content="/bi-components/examples/docusaurus/bi-components/"></head></html>'
            for name in ("index.html", "revenue/index.html", "404.html"):
                (app / name).parent.mkdir(parents=True, exist_ok=True)
                (app / name).write_text(page)
            for name in ("examples/react-sandbox", "examples/docusaurus"):
                self.assertTrue(versioned_library.publish_app(site, name, f"{versioned_library.FOLDER}/0123456789ab"))
            for name in ("index.html", "revenue/index.html", "404.html"):
                self.assertIn('content="/bi-components/assets/bi-components/0123456789ab/"', (app / name).read_text())
            self.assertFalse((app / "bi-components").exists())
            self.assertEqual(versioned_library.check_apps(site), [])
            (app / "revenue/index.html").write_text(page.replace("/bi-components/examples/docusaurus/bi-components/", "/bi-components/assets/bi-components/missing/"))
            self.assertEqual(len(versioned_library.check_apps(site)), 1)

    def test_an_absolute_meta_must_name_the_copy_of_the_app(self):
        with tempfile.TemporaryDirectory() as tmp:
            site = self.site(tmp)
            app = site / "examples/docusaurus"
            app.mkdir(parents=True)
            (app / "index.html").write_text('<html><head><meta name="bi-components-libraries" content="/elsewhere/"></head></html>')
            with self.assertRaises(ValueError):
                versioned_library.publish_app(site, "examples/docusaurus", "assets/bi-components/0123456789ab")


if __name__ == "__main__":
    unittest.main()


class FilesTest(unittest.TestCase):
    def test_the_folder_holds_every_library_bi_components_loads(self):
        # src/libraries.js: the files bi-components.js loads from its own folder (echarts.js, ssf.js, the outputs)
        libraries = re.findall(r"file: '([^']+)'", (ROOT / "src/libraries.js").read_text(encoding="utf-8"))
        self.assertIn("bi-components-outputs.js", libraries)
        for name in libraries:
            self.assertIn(name, versioned_library.FILES)
