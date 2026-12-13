// The component of `bi_components.streamlit.dashboard` and `visual` (st.components.v2): a sandboxed dashboard in a
// Streamlit page. A live dashboard asks its queries, which Python answers; a visual (`data.frozen`) shows the frozen
// figures written in its HTML (table="q_..."), in a <bi-visual> of conversation.css, as the playground does, and asks
// nothing: every query is refused in the browser.
//
// It runs in the Streamlit page, with the privileges of the page, so it never puts dashboard HTML in
// the page itself: the dashboard only ever lives in <iframe sandbox="allow-scripts">, created by embedDashboard.
//
// The library is not in the Python package: the component imports bi-components-host.js from `data.library` (jsDelivr
// at the version of the package by default, or `library_url`), and the frames load bi-components.js and the libraries
// next to it (echarts.js, ssf.js, bi-components-outputs.js), as with every other integration.

// layout.css and Inter, which embedDashboard links from the folder of bi-components-host.js by default. The frame is
// sandboxed (its origin is null): a server that sends no CORS header (Streamlit's static files, an intranet server)
// would not give them to it. So the component reads them once, from the page, and gives them to every frame as text
// (the font as a data: URL, which the CSP of the frame allows). When they cannot be read, the frame links them as by default.
async function frameStyle(library) {
  try {
    const [layout, font] = await Promise.all([
      fetch(new URL("layout.css", library)).then((response) => (response.ok ? response.text() : Promise.reject(new Error(response.statusText)))),
      fetch(new URL("inter.woff2", library)).then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(response.statusText)))),
    ]);
    let binary = "";
    const bytes = new Uint8Array(font);
    for (let start = 0; start < bytes.length; start += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
    }
    return { layout: false, css: `${layout}
@layer bic {
  @font-face { font-family: "Inter"; font-style: normal; font-weight: 100 900; font-display: swap; src: url("data:font/woff2;base64,${btoa(binary)}") format("woff2"); }
  :root { --bic-font: "Inter", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
}` };
  }
  catch {
    return {};
  }
}

// One import per address of the library, shared by every dashboard of the page
const libraries = new Map();
function loadLibrary(address) {
  const library = new URL(address, document.baseURI).href;
  if (!libraries.has(library)) {
    const loading = Promise.all([import(library), frameStyle(library)]).then(([module, style]) => {
      if (typeof module.embedDashboard !== "function") {
        throw new Error("it does not export embedDashboard: give the address of bi-components-host.js");
      }
      return { library, embedDashboard: module.embedDashboard, style };
    });
    loading.catch(() => libraries.delete(library));  // tried again by the next component
    libraries.set(library, loading);
  }
  return libraries.get(library);
}

// Where the dashboard would be, when the library cannot be loaded: what happened, and what to change
function showError(parentElement, address, error) {
  const root = parentElement.querySelector(".bic-host-root");
  if (!root) {
    return;
  }
  const message = document.createElement("div");
  message.className = "bic-host-error";
  message.setAttribute("role", "alert");
  message.textContent = `BI Components could not be loaded from ${address} (${error?.message || error}). `
    + "Check library_url of bi_components.streamlit: the address of bi-components-host.js, reachable from the browser, "
    + "with the other files of dist/ next to it.";
  root.replaceChildren(message);
}

// conversation.css of the library, for <bi-visual>: linked once per component, from the folder of the library
function linkConversationCss(parentElement, library) {
  if (!parentElement.querySelector("link[data-bic-conversation]")) {
    const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href: new URL("conversation.css", library).href });
    link.dataset.bicConversation = "";
    parentElement.prepend(link);
  }
}

const FROZEN = 'A visual of the conversation shows the results of query_data only (table="q_..."): ask for a live dashboard.';
const COALESCING_WINDOW_MS = 10;
const EVENTS_WINDOW_MS = 250;  // events of the browser go to Python together
const MAX_EVENTS = 50;          // kept until Python has read them (it skips those it has, by their id)
const instances = new WeakMap();  // parentElement -> state of one mounted dashboard

// `param-*` attributes travel to Python, which decides what they mean (`validate_spec(sanitize_params=...)`).
// Here they are only bounded: plain values under plain names, as the filters are.
const isPlain = (value) => ["number", "boolean"].includes(typeof value) || (typeof value === "string" && value.length <= 256);
const plainParams = (params) => Object.fromEntries(Object.entries(params).filter(([name, value]) => /^\w{1,100}$/.test(name) && isPlain(value)).slice(0, 50));

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// A visual: its frame grows to its content, under its title, and asks nothing
function createVisual(parentElement, data, { embedDashboard, style }) {
  const root = parentElement.querySelector(".bic-host-root");
  const figure = document.createElement("bi-visual");
  root.replaceWith(figure);
  if (data.title) {
    figure.append(Object.assign(document.createElement("figcaption"), { textContent: data.title }));
  }
  figure.append(root);
  root.dataset.frozen = "";
  const inst = { html: undefined, given: data.state, frozen: true, inFlight: new Map(), unsettledSpecs: new Map() };
  inst.dashboard = embedDashboard(root, {
    ...style,
    state: data.state,
    title: data.title || "Visual",
    autoHeight: data.height ? data.height : true,
    resolveQuery: () => Promise.reject(new Error(FROZEN)),
  });
  return inst;
}

function create(parentElement, data, { embedDashboard, style }) {
  const inst = { unsettledSpecs: new Map(), inFlight: new Map(), timer: null, batchSeq: 0, rpcSeq: 0, html: undefined, given: {}, setStateValue: null, events: [], eventSeq: 0, eventTimer: null, forward: false };
  // The numbers of the events start again with each mounted component: Python reads them per `source`
  inst.source = `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  inst.dashboard = embedDashboard(parentElement.querySelector(".bic-host-root"), {
    ...style,
    state: data.state,
    sanitizeParams: plainParams,
    // With `dashboard(on_event=...)`: what happens in the browser, for Python to log. The queries are logged by
    // answer_batch in Python (with their time there), so only a refusal of the browser's own checks is sent.
    onEvent(event) {
      if (!inst.forward || event.type === "query" || (event.type === "query_refused" && event.refused_by !== "browser")) {
        return;
      }
      inst.events = [...inst.events, { ...event, id: ++inst.eventSeq }].slice(-MAX_EVENTS);
      inst.eventTimer ||= setTimeout(() => {
        inst.eventTimer = null;
        inst.setStateValue("events", { source: inst.source, events: inst.events });
      }, EVENTS_WINDOW_MS);
    },
    // One Python rerun answers many queries: they are gathered, then sent together.
    resolveQuery(spec) {
      const rpcId = `r${++inst.rpcSeq}`;
      const answer = new Promise((resolve, reject) => inst.inFlight.set(rpcId, { resolve, reject }));
      // A named query comes with the filters and period of the viewer. The options of the page
      // (<option-filter option="...">) are not part of a query: they travel next to it, for Python to read.
      const { options } = inst.dashboard.state;
      inst.unsettledSpecs.set(rpcId, Object.keys(options).length ? { ...spec, options: { ...options } } : spec);
      // Fixed window, never restarted by a new query: charts (t = 0) and batched score cards (t = 4 ms)
      // leave in the same batch. The batch holds every query still waiting, not only the new ones,
      // so nothing is lost when Streamlit drops a run to start a newer one.
      if (!inst.timer) {
        inst.timer = setTimeout(() => {
          inst.timer = null;
          if (inst.unsettledSpecs.size > 0) {
            inst.setStateValue("pending_queries", { seq: ++inst.batchSeq, queries: Object.fromEntries(inst.unsettledSpecs) });
          }
        }, COALESCING_WINDOW_MS);
      }
      return answer;
    },
  });
  inst.given = data.state;
  return inst;
}

// What Python gives at each run, applied to the mounted dashboard
function update(inst, data) {
  if (!inst.frozen) {
    inst.root.style.height = `${data.height}px`;
  }

  // Answers computed by Python during the last rerun
  for (const [rpcId, outcome] of Object.entries(data.settled_queries || {})) {
    const waiting = inst.inFlight.get(rpcId);
    if (waiting) {
      inst.inFlight.delete(rpcId);
      inst.unsettledSpecs.delete(rpcId);
      if (outcome.error) { waiting.reject(new Error(outcome.error)); }
      else { waiting.resolve({ rows: outcome.rows, meta: outcome.meta }); }
    }
  }

  // What Python gives now and did not give before: only that is pushed, so the filters and the period the
  // viewer chose in the dashboard stay when the application changes something else (the theme, a variable).
  const changed = Object.fromEntries(Object.entries(data.state).filter(([name, value]) => !same(inst.given[name], value)));
  inst.given = data.state;
  if (inst.html !== data.html) {
    // Another dashboard: the only case where the iframe document is replaced. It starts from the state Python gives.
    inst.inFlight.forEach((waiting) => waiting.reject(new Error("Dashboard replaced")));
    inst.inFlight.clear();
    inst.unsettledSpecs.clear();
    inst.html = data.html;
    inst.dashboard.load(data.html, data.state);
  }
  else if (Object.keys(changed).length) {
    inst.dashboard.setState(changed);  // pushed to the running dashboard: no reload, no flicker
  }
}

export default function ({ parentElement, data, setStateValue }) {
  // One mount per element: the library is imported once (its address is the one of the first run), then the
  // dashboard is created and every run updates it
  let mount = instances.get(parentElement);
  if (!mount) {
    mount = { inst: null, destroyed: false };
    instances.set(parentElement, mount);
    const root = parentElement.querySelector(".bic-host-root");
    if (!data.frozen) {
      root.style.height = `${data.height}px`;
    }
    loadLibrary(data.library).then((library) => {
      if (mount.destroyed) {
        return;
      }
      linkConversationCss(parentElement, library.library);
      const inst = mount.data.frozen ? createVisual(parentElement, mount.data, library) : create(parentElement, mount.data, library);
      inst.root = root;
      inst.setStateValue = mount.setStateValue;
      inst.forward = mount.data.events === true;
      mount.inst = inst;
      update(inst, mount.data);
    }).catch((error) => showError(parentElement, data.library, error));
  }
  mount.data = data;
  mount.setStateValue = setStateValue;
  if (mount.inst) {
    mount.inst.setStateValue = setStateValue;
    mount.inst.forward = data.events === true;
    update(mount.inst, data);
  }

  return () => {
    mount.destroyed = true;
    if (mount.inst) {
      mount.inst.dashboard.destroy();  // the iframe goes with it
      clearTimeout(mount.inst.timer);
      clearTimeout(mount.inst.eventTimer);
    }
    instances.delete(parentElement);
  };
}
