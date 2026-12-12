// The libraries bi-components.js loads on demand, from its folder or the one the page gives (see librariesFolder):
// ECharts when the first chart renders, SSF when a score card has a spreadsheet format ('#,##0.0,"k"'), the tabs of
// the outputs when a page declares two outputs or more. A page with only score cards and tables never downloads
// ECharts.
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
// bi-components.js does not know where its libraries are (see librariesFolder): it then says so, once.
//
// `uses` is a function of the library the components call: what tells it from anything else of that name on the
// window (an element with id="echarts" is window.echarts too).
export const LIBRARIES = Object.freeze({
  echarts: Object.freeze({ file: 'echarts.js', global: 'echarts', uses: 'init', cdn: 'https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.min.js' }),
  ssf: Object.freeze({ file: 'ssf.js', global: 'SSF', uses: 'format', cdn: 'https://cdn.jsdelivr.net/npm/ssf@0.11.2/ssf.js' }),
  // The tabs of the outputs (src/outputs/ui.js), for a page with two outputs or more: built from src/, at the version
  // of the package (`own`: not a dependency)
  outputs: Object.freeze({ file: 'bi-components-outputs.js', global: 'BIComponentsOutputs', uses: 'mountOutputs', cdn: 'https://cdn.jsdelivr.net/npm/bi-components@1.14.1/dist/bi-components-outputs.js', own: true }),
});

// The library on the window, or null: window.echarts of a page that loaded ECharts itself, not <div id="echarts">
export function libraryOn(win, name) {
  const { global, uses } = LIBRARIES[name];
  const value = win[global];
  return value && typeof value[uses] === 'function' ? value : null;
}

// The files next to bi-components.js: what a sandboxed frame may load besides it
export const LIBRARY_FILES = Object.freeze(Object.values(LIBRARIES).map((library) => library.file));

// The setting that says where the libraries are, for a page of your own:
//
//   <meta name="bi-components-libraries" content="/assets/bi-components/">   in the page, before the first chart
//   BIComponents.librariesFolder('/assets/bi-components/')                    in a script, before the first chart
//
// The value is a folder (relative to the page), or "jsdelivr" to take them from jsDelivr without a word.
export const LIBRARIES_META = 'bi-components-libraries';
export const JSDELIVR = 'jsdelivr';

// Where bi-components.js takes its libraries from -> { folder, from }. `folder` null means jsDelivr (`cdn`).
// In order, the first that applies:
// 1. a sandboxed frame: the folder of bi-components.js, always. The Host allowed exactly the files of that folder,
//    and a setting written in the dashboard (untrusted) is not read.                              from: 'frame'
// 2. the setting (see above), when the page gives one.                                from: 'setting' or 'jsdelivr'
// 3. the folder of bi-components.js, when the <script> that runs it is a file named bi-components*.js
//    (`document.currentScript`, only set while a classic script first runs).                      from: 'script'
// 4. else jsDelivr: a bundle of an application (its <script> is main.3f2a.js), a dynamic import, the modules
//    of src/ used without a build. The components say so once in the console (see fallbackNotice).  from: 'none'
//
// `base` is the address of the page, for a relative setting. A setting that is not a folder throws.
export function librariesFolder({ script = null, embedded = false, setting = null, base } = {}) {
  const src = script?.src || null;
  if (embedded && src) {
    return { folder: new URL('.', src).href, from: 'frame' };
  }
  if (!embedded && setting !== null && setting !== undefined && String(setting).trim() !== '') {
    const value = String(setting).trim();
    if (value.toLowerCase() === JSDELIVR) {
      return { folder: null, from: JSDELIVR };
    }
    let url;
    try {
      url = new URL(value.endsWith('/') ? value : `${value}/`, base);
    }
    catch {
      throw new Error(`The folder of the libraries of bi-components.js is an address or "${JSDELIVR}", got "${value}"`);
    }
    if (!/^https?:$/.test(url.protocol) || url.search || url.hash) {
      throw new Error(`The folder of the libraries of bi-components.js is an http(s) folder or "${JSDELIVR}", got "${value}"`);
    }
    return { folder: url.href, from: 'setting' };
  }
  if (src && /^bi-components/i.test(new URL(src).pathname.split('/').pop())) {
    return { folder: new URL('.', src).href, from: 'script' };
  }
  return { folder: null, from: 'none' };
}

// What the console says, once, when jsDelivr is used because nothing said where the libraries are: an application
// that bundled the components, or a page with a strict policy or no Internet, must know where ECharts comes from.
export function fallbackNotice(name) {
  const { file } = LIBRARIES[name];
  return `bi-components.js loads ${file} from jsDelivr (cdn.jsdelivr.net): it does not know the folder of its libraries `
    + '(it is not run by a <script> named bi-components*.js, for instance inside a bundle). To serve them yourself, '
    + 'copy the files of dist/ and give their folder before the first chart: '
    + `<meta name="${LIBRARIES_META}" content="/assets/bi-components/"> or BIComponents.librariesFolder('/assets/bi-components/'). `
    + `To keep jsDelivr without this message: content="${JSDELIVR}".`;
}

// The address of a library: next to bi-components.js, or on jsDelivr
export function libraryUrl(name, folder) {
  const library = LIBRARIES[name];
  if (!library) {
    throw new Error(`Unknown library "${name}": ${Object.keys(LIBRARIES).join(', ')}`);
  }
  return folder ? new URL(library.file, folder).href : library.cdn;
}

// What to say when a library cannot be loaded, from where it was looked for (`where`, from librariesFolder): the
// usual cause is a copy of bi-components.js alone, or a folder given without the files in it
export function loadError(name, url, where) {
  const { file } = LIBRARIES[name];
  if (where?.from === 'setting') {
    return new Error(`bi-components.js loads ${file} from the folder given by "${LIBRARIES_META}": copy it there (${url} could not be loaded)`);
  }
  return new Error(where?.folder
    ? `bi-components.js loads ${file} from the same folder: copy it next to it (${url} could not be loaded)`
    : `${file} could not be loaded from ${url}`);
}

// Loads each library once, whoever asks first (one promise, shared). A library already on the window (a page that
// loaded ECharts itself, or the echarts.js a Host puts before bi-components.js) is used as it is.
//
// `win` is the window, `folder(name)` gives where the libraries are ({ folder, from } of librariesFolder), asked
// only when a library is not on the window yet, and `loadScript(url)` adds a classic script and resolves when it
// ran: given by src/components/libraries.js, replaced by fakes in the tests.
export function createLoader({ win, folder, loadScript }) {
  const loading = new Map();
  return function load(name) {
    if (!loading.has(name)) {
      const promise = (async () => {
        if (libraryOn(win, name)) {
          return libraryOn(win, name);
        }
        // The folder is looked for once the script that runs the components has ended: a chart already on the page
        // asks for ECharts as the components start, and a bundle gives the folder in the next line
        // (`import 'bi-components/components'; BIComponents.librariesFolder('/assets/bi-components/')`)
        await null;
        if (libraryOn(win, name)) {
          return libraryOn(win, name);
        }
        const where = folder(name);
        const url = libraryUrl(name, where.folder);
        try {
          await loadScript(url);
        }
        catch {
          throw loadError(name, url, where);
        }
        if (!libraryOn(win, name)) {
          throw loadError(name, url, where);
        }
        return libraryOn(win, name);
      })();
      // A failure is not kept: the next chart tries again (a network that came back, a file copied since)
      promise.catch(() => loading.delete(name));
      loading.set(name, promise);
    }
    return loading.get(name);
  };
}
