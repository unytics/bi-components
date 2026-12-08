// A Docusaurus site of metrics documentation: each page says what a metric means, and shows it, live.
// The figures are drawn in the browser by BI Components, on the sample orders of the examples (DuckDB-WASM), with
// the file of measures of the examples: the definitions on the page and the figures come from the same file.
//
//   npm install && npm start          http://localhost:3000/bi-components/examples/docusaurus/
//   npm run build && npm run serve    the built site (dist/)
//
// Published at https://unytics.io/bi-components/examples/docusaurus/ with the documentation of BI Components.
import { themes } from 'prism-react-renderer';

// The address of the site: the one of unytics.io, which `npm start` uses too
const BASE_URL = '/bi-components/examples/docusaurus/';

/** @type {import('@docusaurus/types').Config} */
export default {
  title: 'Shop metrics',
  tagline: 'What each metric of the shop means, with its figures',
  url: 'https://unytics.io',
  baseUrl: BASE_URL,
  trailingSlash: true,
  onBrokenLinks: 'throw',
  i18n: { defaultLocale: 'en', locales: ['en'] },

  // The sample data of the examples (orders.csv, measures.json), served at the root of the site. In your own
  // site, put your files in static/.
  staticDirectories: ['static', '../data'],

  headTags: [
    // Where bi-components.js loads echarts.js and ssf.js from: the copy of dist/ that `npm run copy-library` puts
    // in static/ (without it, they come from jsDelivr and the console says so). On unytics.io, the documentation
    // site points this at its own versioned folder (scripts/versioned_library.py).
    { tagName: 'meta', attributes: { name: 'bi-components-libraries', content: `${BASE_URL}bi-components/` } },
  ],

  presets: [
    [
      'classic',
      /** @type {import('@docusaurus/preset-classic').Options} */
      ({
        docs: { routeBasePath: '/', sidebarPath: './sidebars.js' },
        blog: false,
        theme: { customCss: './src/css/custom.css' },
      }),
    ],
  ],

  themeConfig: {
    colorMode: { respectPrefersColorScheme: true },
    navbar: {
      title: 'Shop metrics',
      items: [
        { href: 'https://unytics.io/bi-components/guides/docs-pages/#in-docusaurus', label: 'How it is made', position: 'right' },
        { href: 'https://github.com/unytics/bi-components/tree/main/docs/examples/docusaurus', label: 'Source', position: 'right' },
      ],
    },
    footer: {
      style: 'light',
      copyright: 'An example of <a href="https://unytics.io/bi-components/">BI Components</a>: sample orders of a shop, not real data.',
    },
    prism: { theme: themes.github, darkTheme: themes.dracula },
  },
};
