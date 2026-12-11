"""scripts/example_pages.py: a code of the examples is followed by the names of its guides, each a link; every
example page of the menu has a head, whose title loses its code; every card spells out its code."""

import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

import example_pages  # noqa: E402

PAGE = ('<h1 id="sales-dashboard-1-a">Sales dashboard · 1 · A<a class="headerlink" href="#x">¶</a></h1>'
        '<p>Text <span class="ex-card__tag">1 · A, 2 · B</span></p>')


class Codes(unittest.TestCase):
    def test_writers_then_answerers(self):
        self.assertEqual(example_pages.keys("2 · B"), ["2", "B"])
        self.assertEqual(example_pages.keys("1 · B, C"), ["1", "B", "C"])
        self.assertEqual(example_pages.keys("1 · A, 2 · B"), ["1", "2", "A", "B"])

    def test_not_a_code(self):
        with self.assertRaises(ValueError):
            example_pages.keys("static")

    def test_each_guide_is_a_link_from_the_page(self):
        html = example_pages.spelled("2 · B", "../../../")
        self.assertIn('<span class="ex-setup__code">2 · B</span>', html)
        self.assertIn('href="../../../guides/model-in-your-app/">2 · A model in your app</a>', html)
        self.assertIn('href="../../../guides/your-server/">B · Your server</a>', html)


class Pages(unittest.TestCase):
    def test_an_example_page_gets_its_head_and_its_title_loses_its_code(self):
        html = example_pages.page_content(PAGE, "examples/code/sales-dashboard.md", "examples/code/sales-dashboard/")
        self.assertIn(">Sales dashboard<a", html)
        head = html.split("</h1>", 1)[1]
        self.assertTrue(head.startswith('<div class="ex-head">'))
        self.assertIn('href="https://unytics.io/bi-components/examples/sales-dashboard/"', head)
        self.assertIn('src="../../../assets/examples/sales-dashboard.jpg"', head)
        self.assertIn('alt="The sales dashboard', head)
        self.assertIn('href="../../../guides/on-a-file/"', head)

    def test_a_title_keeps_what_follows_its_code(self):
        html = example_pages.page_content('<h1 id="p">Playground · 2 · B: the example server</h1>',
                                          "examples/code/server.md", "examples/code/server/")
        self.assertIn(">Playground: the example server</h1>", html)

    def test_a_card_spells_out_its_code_on_any_page(self):
        html = example_pages.page_content(PAGE, "guides/on-a-file.md", "guides/on-a-file/")
        self.assertNotIn("ex-head", html)
        self.assertIn('class="ex-setup ex-setup--card"', html)
        self.assertIn('href="../../guides/page-or-app/">1 · Your page or app</a>', html)

    def test_every_example_page_of_the_menu_has_a_head_with_its_screenshot(self):
        menu = (ROOT / "mkdocs.yml").read_text().split("  - Examples:", 1)[1].split("  - Guides:", 1)[0]
        pages = {path for path in re.findall(r":\s*(examples/\S+\.md)$", menu, re.M)
                 if path not in ("examples/README.md", "examples/assemble.md")}
        self.assertEqual(pages, set(example_pages.PAGES))
        for page, (code, picture, _, alt) in example_pages.PAGES.items():
            example_pages.keys(code)
            self.assertTrue((ROOT / "docs/assets" / picture).is_file(), page)
            self.assertTrue(alt, page)

    def test_every_card_has_a_code(self):
        for card in sorted((ROOT / "docs/examples/_cards").glob("*.md")):
            codes = re.findall(r'<span class="ex-card__tag">([^<]+)</span>', card.read_text())
            self.assertEqual(len(codes), 1, card.name)
            example_pages.keys(codes[0])


if __name__ == "__main__":
    unittest.main()
