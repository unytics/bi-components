// The folder of bi-components.js, echarts.js and ssf.js, named once in src/app.html. The page is read only in the
// browser (`browser`): prerendering runs this module in Node, which has no document.
import { browser } from '$app/environment';

// The full address, from the address of the page: the frame loads bi-components.js from there
const meta = browser ? document.querySelector('meta[name="bi-components-libraries"]') : null;
export const LIBRARY = meta ? new URL(meta.content, document.baseURI).href : null;
