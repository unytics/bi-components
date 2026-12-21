// The look of a dashboard in a page of its own (a Claude artifact, a plain HTML page, served or opened from disk):
// bi-components.js, loaded by a classic <script> from an http(s) or file: address, adds layout.css and the font Inter
// from its own folder, so that the page looks as a frame of embedDashboard does with the same tags. Not in a frame of
// embedDashboard (it has both), not in a page that links a layout.css itself, not when the script says
// data-layout="false", and not as a module or in the bundle of an application (no `document.currentScript` named
// bi-components.js, or bi-components-<name>.js as `bi-components bundle` names one: an application styles its own pages).
import { isLayoutStylesheet, isLibraryScript } from './page_tags.js';

// dist/inter.woff2: Inter (SIL Open Font License, dist/inter-LICENSE.txt), latin, every weight
export const FONT_FILE = 'inter.woff2';
export const FONT_STACK = '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

// The files next to the script, or null when the script is not bi-components.js, or not at an http(s) or file:
// address (blob:, data:...: no folder to read them from)
export function pageStyleFiles(src) {
  let url;
  try {
    url = new URL(src);
  }
  catch {
    return null;
  }
  if (!/^(https?|file):$/.test(url.protocol) || !isLibraryScript(url.pathname)) {
    return null;
  }
  return { layout: new URL('layout.css', url).href, font: new URL(FONT_FILE, url).href };
}

// In the layer "bic": any rule of the page wins, its own --bic-font too
export function fontCss(font) {
  return `@layer bic {
  @font-face { font-family: "Inter"; font-style: normal; font-weight: 100 900; font-display: swap; src: url("${String(font).replace(/["\\\n]/g, encodeURIComponent)}") format("woff2"); }
  :root { --bic-font: ${FONT_STACK}; }
}`;
}

// Read while bi-components.js first runs: `document.currentScript` is its element only then
export function addPageStyle(doc = globalThis.document, script = doc?.currentScript) {
  if (!doc || !script || script.dataset?.layout === 'false') {
    return false;
  }
  const files = pageStyleFiles(script.src);
  if (!files || doc.getElementById('bic-layout')) {
    return false;
  }
  const linked = Array.from(doc.querySelectorAll('link[rel~="stylesheet"][href]')).some((link) => isLayoutStylesheet(new URL(link.getAttribute('href'), doc.baseURI).pathname));
  if (linked) {
    return false;
  }
  const head = doc.head || doc.documentElement;
  const link = Object.assign(doc.createElement('link'), { id: 'bic-layout', rel: 'stylesheet', href: files.layout });
  const style = Object.assign(doc.createElement('style'), { id: 'bic-font', textContent: fontCss(files.font) });
  head.prepend(link, style);
  return true;
}
