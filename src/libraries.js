// The libraries bi-components.js loads on demand, from the folder it comes from: ECharts when the first chart
// renders, SSF when a score card has a spreadsheet format ('#,##0.0,"k"'). A page with only score cards and
// tables never downloads ECharts.
//
//   dist/bi-components.js   the components
//   dist/echarts.js         Apache ECharts, whole, as a classic script: window.echarts
//   dist/ssf.js             SSF (SheetJS), as a classic script: window.SSF
//
// This one list is read by the build (scripts/build.mjs writes the files), by the Host (each sandboxed frame may
// load these files next to bi-components.js, and nothing else) and by the components (src/components/libraries.js).
// No DOM here: the module also runs in Node.
//
// `cdn` is the same file on jsDelivr, with the version the build checks against node_modules. It is used when
// bi-components.js does not know its folder: the modules of src/ used without a build, or the built file put
// inside a bundle of an application.
export const LIBRARIES = Object.freeze({
  echarts: Object.freeze({ file: 'echarts.js', global: 'echarts', cdn: 'https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.min.js' }),
  ssf: Object.freeze({ file: 'ssf.js', global: 'SSF', cdn: 'https://cdn.jsdelivr.net/npm/ssf@0.11.2/ssf.js' }),
});

// The files next to bi-components.js: what a sandboxed frame may load besides it
export const LIBRARY_FILES = Object.freeze(Object.values(LIBRARIES).map((library) => library.file));

// Where bi-components.js takes its libraries from, decided once at start-up from the <script> element that runs it
// (`document.currentScript`, which is only set while a classic script first runs):
// - its own folder, when the script is bi-components.js itself (its file name starts with "bi-components"), or
//   when it runs in a sandboxed frame, where the Host allowed exactly the files of that folder;
// - else null: jsDelivr (`cdn`).
export function librariesFolder(script, { embedded = false } = {}) {
  const src = script?.src;
  if (!src) {
    return null;
  }
  const url = new URL(src);
  const name = url.pathname.split('/').pop();
  return embedded || /^bi-components/i.test(name) ? new URL('.', url).href : null;
}

// The address of a library: next to bi-components.js, or on jsDelivr
export function libraryUrl(name, folder) {
  const library = LIBRARIES[name];
  if (!library) {
    throw new Error(`Unknown library "${name}": ${Object.keys(LIBRARIES).join(', ')}`);
  }
  return folder ? new URL(library.file, folder).href : library.cdn;
}

// What to say when a library cannot be loaded: the usual cause is a copy of bi-components.js alone
export function loadError(name, url, folder) {
  const { file } = LIBRARIES[name];
  return new Error(folder
    ? `bi-components.js loads ${file} from the same folder: copy it next to it (${url} could not be loaded)`
    : `${file} could not be loaded from ${url}`);
}

// Loads each library once, whoever asks first (one promise, shared). A library already on the window (a page that
// loaded ECharts itself, or the echarts.js a Host puts before bi-components.js) is used as it is.
//
// `win` is the window, `folder` the result of librariesFolder, and `loadScript(url)` adds a classic script and
// resolves when it ran: given by src/components/libraries.js, replaced by fakes in the tests.
export function createLoader({ win, folder, loadScript }) {
  const loading = new Map();
  return function load(name) {
    if (!loading.has(name)) {
      const { global } = LIBRARIES[name];
      const url = libraryUrl(name, folder);
      const promise = (async () => {
        if (win[global]) {
          return win[global];
        }
        try {
          await loadScript(url);
        }
        catch {
          throw loadError(name, url, folder);
        }
        if (!win[global]) {
          throw loadError(name, url, folder);
        }
        return win[global];
      })();
      // A failure is not kept: the next chart tries again (a network that came back, a file copied since)
      promise.catch(() => loading.delete(name));
      loading.set(name, promise);
    }
    return loading.get(name);
  };
}
