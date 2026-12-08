// Every page is written to HTML at build time (adapter-static): the tags of BI Components are in that HTML, and
// the browser draws them once the library is loaded (src/lib/library.js). A folder per page (sandbox/index.html):
// the addresses GitHub Pages serves.
export const prerender = true;
export const trailingSlash = 'always';
