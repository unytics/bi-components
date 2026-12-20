// Loads the libraries of src/libraries.js in the page: a classic <script> for each, once.
//
// The <script> of bi-components.js is read here, at start-up: `document.currentScript` is that element only while
// it first runs (the built file runs every module of its bundle then, this one included). In a module of src/ it
// is null. The folder itself is decided later, when the first library is needed: a <meta> or a call of
// BIComponents.librariesFolder() written after the components (a bundle that imports them first) still counts.
import { JSDELIVR, LIBRARIES_META, createLoader, fallbackNotice, librariesFolder } from '../libraries.js';

// (no document in Node, where the modules of the components load too, to be read: nothing is drawn there)
const page = typeof document !== 'undefined';
const script = page ? document.currentScript : null;
export const embedded = page && document.querySelector('meta[name="bi-components"]')?.content === 'embedded';

let setting = null;   // BIComponents.librariesFolder(url)
let decided = null;   // { folder, from }, fixed when the first library is looked for

function lookUp() {
  const meta = document.querySelector(`meta[name="${LIBRARIES_META}"]`)?.content;
  try {
    return librariesFolder({ script, embedded, setting: setting ?? meta, base: document.baseURI });
  }
  catch (error) {
    // A <meta> with a wrong value: said, and read as if there were none (a call of librariesFolder throws instead)
    console.error(error.message);
    return librariesFolder({ script, embedded, base: document.baseURI });
  }
}

// Asked by the loader when a library is not on the window: the folder is fixed then, for every library
function where(name) {
  if (!decided) {
    decided = lookUp();
    if (decided.from === 'none') {
      // jsDelivr because nothing said where the libraries are: an application must know (a strict policy, no Internet)
      console.warn(fallbackNotice(name));
    }
  }
  return decided;
}

function loadScript(url) {
  return new Promise((resolve, reject) => {
    // No `crossorigin`, as the <script> of bi-components.js in a frame: any server can give the file
    const element = Object.assign(document.createElement('script'), { src: url });
    element.onload = () => resolve();
    element.onerror = () => reject(new Error(`${url} could not be loaded`));
    document.head.append(element);
  });
}

// loadLibrary('echarts') -> Promise of window.echarts
export const loadLibrary = createLoader({ win: page ? window : {}, folder: where, loadScript });

// BIComponents.librariesFolder('/assets/bi-components/'): where echarts.js and ssf.js are, for a page whose
// bi-components.js is inside a bundle (or anywhere else). Called right after the import, in the same script: the
// folder is looked for once that script ended (src/libraries.js, createLoader). "jsdelivr" keeps jsDelivr without a
// message. With no argument: the folder used (null for jsDelivr).
export function setLibrariesFolder(...args) {
  if (!args.length) {
    return (decided ?? lookUp()).folder;
  }
  const [value] = args;
  if (embedded) {
    console.warn('BIComponents.librariesFolder() is ignored in a sandboxed frame: the libraries are those next to bi-components.js, which the Host allowed');
    return (decided ?? lookUp()).folder;
  }
  const next = librariesFolder({ setting: value, base: document.baseURI });  // throws on a value that is not a folder
  if (next.from !== 'setting' && next.from !== JSDELIVR) {
    throw new Error(`BIComponents.librariesFolder() takes a folder or "${JSDELIVR}", got ${JSON.stringify(value)}`);
  }
  if (decided && decided.folder !== next.folder) {
    console.warn(`BIComponents.librariesFolder(${JSON.stringify(value)}) comes too late: a library was already looked for in ${decided.folder || 'jsDelivr'}. Call it right after the components start (in the script that imports them), or write <meta name="${LIBRARIES_META}" content="..."> in the page.`);
    return decided.folder;
  }
  setting = String(value);
  return next.folder;
}
if (page) {
  window.BIComponents = Object.assign(window.BIComponents || {}, { librariesFolder: setLibrariesFolder });
}
