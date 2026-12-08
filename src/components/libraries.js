// Loads the libraries of src/libraries.js in the page: a classic <script> for each, once.
//
// The folder is read here, at start-up: `document.currentScript` is the <script> of bi-components.js only while it
// first runs (the built file runs every module of its bundle then, this one included). In a module of src/ it is
// null, and the libraries come from jsDelivr, as the modules themselves.
import { LIBRARIES, createLoader, libraryUrl, librariesFolder, loadError } from '../libraries.js';

const script = document.currentScript;
export const embedded = document.querySelector('meta[name="bi-components"]')?.content === 'embedded';
export const folder = librariesFolder(script, { embedded });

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
export const loadLibrary = createLoader({ win: window, folder, loadScript });

// A page of your own whose scripts use window.echarts as soon as they run, written when ECharts was part of
// bi-components.js: those scripts run right after it (it is deferred), before any chart could load ECharts.
// To keep them working unchanged, ECharts is then loaded at once, before bi-components.js returns: downloaded
// synchronously and run as an inline script. A page that loads echarts.js itself, before bi-components.js,
// skips this (see docs/guides/custom-charts.md). Never in a sandboxed frame: there the Host puts echarts.js
// before bi-components.js when the dashboard mentions it, and the frame could not download it this way.
export function pageScriptsUse(name) {
  if (embedded || !script || document.readyState === 'loading') {
    return false;  // in a frame, or the scripts that follow are not parsed yet (bi-components.js without defer)
  }
  const word = new RegExp(`\\b${LIBRARIES[name].global}\\b`);
  return [...document.scripts].some((element) => element !== script && !element.src && word.test(element.textContent));
}

export function loadLibraryNow(name) {
  const { global } = LIBRARIES[name];
  const url = libraryUrl(name, folder);
  try {
    const request = new XMLHttpRequest();
    request.open('GET', url, false);
    request.send();
    if (request.status !== 200) {
      throw new Error(`HTTP ${request.status}`);
    }
    const element = document.createElement('script');
    element.text = `${request.responseText}\n//# sourceURL=${url}`;
    document.head.append(element);  // an inline script runs as soon as it is added
    element.remove();
  }
  catch {
    // (a policy of the page that refuses inline scripts, a server without CORS): the charts still load it later
  }
  if (!window[global]) {
    console.warn(`${loadError(name, url, folder).message}. A script of this page uses ${global} before any chart loaded it: add <script src="${url}" defer></script> before bi-components.js, or write \`const ${global} = await BIComponents.${name}()\`.`);
  }
  return window[global];
}
