// The library, in the browser only. Its modules use `window`, `customElements` and `HTMLElement` as soon as they
// run: imported during prerendering (Node), they would fail. So they are imported from onMount, which never runs
// on the server, and this module reads the page only when `browser` is true.
import { browser } from '$app/environment';

// The folder of bi-components.js, echarts.js and ssf.js, named once in src/app.html. Read when the app starts:
// the folder is relative to the first page, and SvelteKit then changes pages without loading another document.
// The <meta> gets the full address, which the components read when they look for echarts.js.
const meta = browser ? document.querySelector('meta[name="bi-components-libraries"]') : null;
export const LIBRARY = meta ? new URL(meta.content, document.baseURI).href : null;
if (meta) {
  meta.content = LIBRARY;
}

// The components, once: the bi-components.js of that folder, the very file each sandboxed frame loads (one
// download for both). An app could also bundle them: `import('bi-components/components')`.
let loading;
export function loadComponents() {
  loading ??= customElements.get('bar-chart') ? Promise.resolve() : import(/* @vite-ignore */ new URL('bi-components.js', LIBRARY).href);
  return loading;
}
