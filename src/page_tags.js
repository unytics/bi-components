// The lines of a page that load the library itself: `<script src=".../bi-components.js">` and
// `<link rel="stylesheet" href=".../layout.css">`. A Claude artifact or a page of your own needs them; a frame of
// embedDashboard has them already. So the same HTML is written everywhere: the validator accepts these two lines and
// says nothing of them (src/validate.js, and bi_components.validate in Python), and embedDashboard removes them
// before the dashboard goes into its frame (withoutPageTags). Any other script or stylesheet is checked as before.
// Pure: no DOM.

// The file, in any folder, with a query or an anchor: bi-components.js (or .min.js), a bundle of your own
// (bi-components-acme.js, which `bi-components bundle` names so), layout.css. Not the other files of dist/:
// bi-components-host.js, -chat.js, -outputs.js and -duckdb.js
const LIBRARY_SCRIPT = /(?:^|\/)bi-components(?:-(?!(?:host|chat|outputs|duckdb)(?:\.min)?\.js)[\w.-]+?)?(?:\.min)?\.js(?:[?#].*)?$/i;
const LAYOUT_STYLESHEET = /(?:^|\/)layout(?:\.min)?\.css(?:[?#].*)?$/i;

export const isLibraryScript = (address) => LIBRARY_SCRIPT.test(String(address ?? '').trim());
export const isLayoutStylesheet = (address) => LAYOUT_STYLESHEET.test(String(address ?? '').trim());

// attributes: [{ name, value }] (scanHtml) or { name: value }
function read(attributes) {
  if (Array.isArray(attributes)) {
    return Object.fromEntries(attributes.map(({ name, value }) => [String(name).toLowerCase(), value ?? '']));
  }
  return attributes || {};
}

// Whether the opening tag `name` with these attributes loads the library: then nothing is said of it
export function isPageTag(name, attributes) {
  const values = read(attributes);
  if (name === 'script') {
    return isLibraryScript(values.src);
  }
  if (name === 'link') {
    return /(?:^|\s)stylesheet(?:\s|$)/i.test(values.rel || '') && isLayoutStylesheet(values.href);
  }
  return false;
}

const ATTRIBUTE = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
function parseAttributes(text) {
  const values = {};
  for (const match of String(text).matchAll(ATTRIBUTE)) {
    values[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  return values;
}

// The HTML without the lines that load the library (an empty <script src=".../bi-components.js"></script>, a
// <link rel="stylesheet" href=".../layout.css">), and the line break that follows each
export function withoutPageTags(html) {
  return String(html ?? '')
    .replace(/<script\b([^>]*)>\s*<\/script\s*>[^\S\n]*\n?/gi, (whole, attributes) => (isPageTag('script', parseAttributes(attributes)) ? '' : whole))
    .replace(/<link\b([^>]*?)\/?>[^\S\n]*\n?/gi, (whole, attributes) => (isPageTag('link', parseAttributes(attributes)) ? '' : whole));
}
