// The dashboard script in the page: run once the answers it reads are there, and again when they change (a filter, a new
// variable). It runs on an inert copy of the page as it was written; the page then takes what differs, and only that: what
// did not change stays in place, a component with its answer, a field with its focus.
//
// Its code runs in an inline <script>, never through eval: the policy of a sandboxed frame (buildCsp of
// connectors/host-bridge.js) allows the one and refuses the other, and adds nothing here. Every other rule of the frame (no
// network, no origin) holds for it as for any script of the page.
import { DashboardScriptError, READ_BEFORE, SCRIPT_TYPE, SOURCE_NAME, assertDashboardScript, checkResult, failure, readComponents, readScript, wrap } from './dashboard_script.js';
import { dashboardReaders } from './dashboard_read.js';
import { follow, runMarked, runOn } from './dashboard_script_run.js';
import { formatValue } from './format.js';
import { followDashboard } from './components/base_chart.js';

const TAKE = '__bic_dashboard_script';
const HIDDEN = 'data-bic-hidden';
const ERROR = 'bic-dashboard-script-error';

// What the script changed on an element, by a symbol two bundles share (the tabs of the outputs read the original page):
// { attrs: { name: { original, applied } }, children: { original, applied } or null, markup (an element it added) }
const CHANGES = Symbol.for('bic.dashboard_script');
// What the components and the tabs of the outputs write on an element: not a part of the page
const RUNTIME = /^(data-(state|blank|download|exploratory|empty|selected|component|bic-.*)|aria-(busy|pressed|hidden)|role)$/;

// ---- The page as it was written ----

const isPage = (node) => node.nodeType === 3 || (node.nodeType === 1 && node.id !== ERROR && node.id !== 'bic-theme' && !node.classList.contains('bic-outputs'));
// (the attribute itself: a component answers getAttribute with the value of a view)
const written = (element, name) => element.getAttributeNode(name)?.value ?? null;

// The attributes of an element before the script. One that an ordinary script changed since is the one of the page
export function originalAttributes(element) {
  const changed = element[CHANGES]?.attrs || {};
  const attrs = {};
  for (const { name, value } of Array.from(element.attributes)) {
    if (!RUNTIME.test(name) && !Object.hasOwn(changed, name)) {
      attrs[name] = value;
    }
  }
  for (const [name, { original, applied }] of Object.entries(changed)) {
    const now = written(element, name);
    const value = now === applied ? original : now;
    if (value !== null) {
      attrs[name] = value;
    }
  }
  return attrs;
}

// The children of an element before the script, with those an ordinary script added or removed since
export function originalChildren(element) {
  const live = Array.from(element.childNodes).filter(isPage);
  const changed = element[CHANGES]?.children;
  if (!changed) {
    return live;
  }
  const [applied, now] = [new Set(changed.applied), new Set(live)];
  const list = changed.original.filter((node) => !applied.has(node) || now.has(node));
  live.forEach((node, index) => {
    if (!applied.has(node) && !list.includes(node)) {
      const before = live.slice(0, index).reverse().find((one) => list.includes(one));
      list.splice(before ? list.indexOf(before) + 1 : 0, 0, node);
    }
  });
  return list;
}

// The page as it was written, inert: { doc, live: Map(node of the copy -> node of the page) }
function copyPage() {
  const doc = document.implementation.createHTMLDocument('');
  const live = new Map();
  const copy = (node) => {
    if (node.nodeType === 3) {
      const text = doc.createTextNode(node.data);
      live.set(text, node);
      return text;
    }
    const element = doc.importNode(node, node.localName === 'template');
    const attrs = originalAttributes(node);
    Array.from(element.attributes).filter(({ name }) => !Object.hasOwn(attrs, name)).forEach(({ name }) => element.removeAttribute(name));
    Object.entries(attrs).forEach(([name, value]) => element.getAttribute(name) !== value && element.setAttribute(name, value));
    live.set(element, node);
    element.append(...originalChildren(node).map(copy));
    return element;
  };
  doc.documentElement.replaceWith(copy(document.documentElement));
  return { doc, live };
}

// ---- Its run ----

// Calls `use(script)` with the script as a function of its scope (wrap of dashboard_script.js). A script that never ends
// blocks the page: nothing can stop it here.
function withScript(code, nonce, use) {
  let ran = false;
  let error = null;
  window[TAKE] = (script) => {
    ran = true;
    try {
      use(script);
    }
    catch (thrown) {
      // (line: WebKit, whose stack names the document)
      error = failure({ name: thrown?.name, message: thrown?.message ?? String(thrown), stack: thrown?.stack, line: (!thrown?.refused && thrown?.line) || null });
    }
  };
  // A syntax error is said by the window only
  const listen = (event) => {
    // (Safari keeps the message and the line to itself in a sandboxed frame: "Script error.")
    const message = String(event.message).replace(/^(Uncaught )?SyntaxError: /, '');
    error ||= failure({ name: 'SyntaxError', message: /^Script error/.test(message) ? 'this browser does not say where in a sandboxed frame: another browser, or the outputs, say it' : message, line: event.lineno || null });
    event.preventDefault();
  };
  window.addEventListener('error', listen);
  const element = document.createElement('script');
  element.nonce = nonce || '';
  element.textContent = `${TAKE}(${wrap(code)})\n//# sourceURL=${SOURCE_NAME}`;
  document.head.append(element);
  element.remove();
  window.removeEventListener('error', listen);
  delete window[TAKE];
  if (error) {
    throw error;
  }
  if (!ran) {
    throw new DashboardScriptError("The dashboard script did not run: the Content Security Policy of the page refuses inline scripts. Allow them ('unsafe-inline', or a nonce on the script).");
  }
}

// (code, input) -> the HTML it leaves: the same as runDashboardScript of outputs/dashboard_script_node.js, for the tabs of the outputs
export function runInPage(code, input, { nonce = '' } = {}) {
  const doc = new DOMParser().parseFromString(input.html, 'text/html');
  const dashboard = dashboardReaders({
    state: () => input.state, answerOf: (id) => input.answers[id] ?? null, formatText: (value, format) => formatValue(value, format, { locale: input.lang }),
  });
  withScript(code, nonce, (script) => runMarked(script, { document: doc, dashboard, input }));
  return `<!DOCTYPE html>${doc.documentElement.outerHTML}`;
}

// An element and what it holds as a tree of outputs/tree.js: what the checks read
const treeOf = (element, index = null, parent = null) => {
  const node = { tag: element.localName, attrs: {}, children: [], parent, element };
  for (const { name, value } of Array.from(element.attributes)) {
    node.attrs[name] = value;
  }
  index?.set(element, node);
  node.children = Array.from(element.childNodes).filter((child) => child.nodeType === 1 || child.nodeType === 3)
    .map((child) => (child.nodeType === 3 ? { tag: '#text', text: child.data, parent: node } : treeOf(child, index, node)));
  return node;
};

// ---- The page takes what differs ----

const changesOf = (element) => {
  element[CHANGES] ||= { attrs: {}, children: null, markup: null };
  return element[CHANGES];
};

// The nodes that keep their place when a list becomes another: the longest run in the same order
function inPlace(nodes, rank) {
  const ranks = nodes.map((node) => rank.get(node));
  if (ranks.every((value, index) => !index || value > ranks[index - 1])) {
    return new Set(nodes);
  }
  const best = ranks.map(() => 1);
  const previous = ranks.map(() => -1);
  let last = 0;
  ranks.forEach((value, index) => {
    for (let before = 0; before < index; before += 1) {
      if (ranks[before] < value && best[before] + 1 > best[index]) {
        best[index] = best[before] + 1;
        previous[index] = before;
      }
    }
    last = best[index] > best[last] ? index : last;
  });
  const kept = new Set();
  for (let index = last; index >= 0; index = previous[index]) {
    kept.add(nodes[index]);
  }
  return kept;
}

// result: the document element of the inert page the script left; liveOf(node): the node of the page it is, or undefined;
// answers: Map(element of result -> the loaded answer it takes); keep(element): true for one that must stay in the page
function applyPage(result, { liveOf, answers, keep }) {
  const placed = new Set();
  const visit = (node) => {
    placed.add(liveOf(node));
    node.childNodes.forEach(visit);
  };
  visit(result);
  const drawn = [];

  const attributes = (live, target) => {
    const changes = changesOf(live);
    const originals = changes.markup === null ? originalAttributes(live) : {};
    const names = new Set([...Object.keys(originals), ...Object.keys(changes.attrs), ...Array.from(target.attributes, ({ name }) => name)]);
    const attrs = {};
    for (const name of names) {
      const [original, applied] = [originals[name] ?? null, target.getAttribute(name)];
      if (written(live, name) !== applied) {
        if (applied === null) {
          live.removeAttribute(name);
        }
        else {
          live.setAttribute(name, applied);
        }
      }
      if (original !== applied) {
        attrs[name] = { original, applied };
      }
    }
    changes.attrs = attrs;
  };

  const answer = (live, target) => {
    const loaded = answers.get(target) || null;
    const before = live.loaded_from || null;
    if (loaded !== before && typeof live.reuse_answer === 'function') {
      live.reuse_answer(loaded);
      if (live.isConnected && (loaded?.answer !== before?.answer || !loaded !== !before)) {
        drawn.push(live);
      }
    }
  };

  // The nodes the script added, among those it added there the time before: the same markup, then the same id, then the
  // same tag in the same order. A component keeps its drawing, a field its focus
  const reuse = (targets, added) => {
    const left = new Set(added);
    const found = new Map();
    const tries = [
      (target, node) => target.nodeType === 1 && node[CHANGES]?.markup === target.outerHTML,
      (target, node) => target.nodeType === 1 && target.id && node.id === target.id,
      (target, node) => target.nodeType === 3 || (!target.id && !node.id),
    ];
    for (const same of tries) {
      for (const target of targets.filter((one) => !found.has(one))) {
        for (const node of left) {
          if (node.nodeType === target.nodeType && node.localName === target.localName && same(target, node)) {
            found.set(target, node);
            left.delete(node);
            break;
          }
        }
      }
    }
    return found;
  };

  const children = (live, target) => {
    const changes = changesOf(live);
    const originals = changes.markup === null ? originalChildren(live) : [];
    const targets = Array.from(target.childNodes).filter((node) => node.nodeType === 1 || node.nodeType === 3);
    const before = new Set(originals);
    const reused = reuse(targets.filter((node) => !liveOf(node)), (changes.children?.applied || []).filter((node) => !before.has(node) && !placed.has(node) && node.parentNode === live));
    const nodes = targets.map((node) => {
      const own = liveOf(node) || reused.get(node);
      if (node.nodeType === 3) {
        const text = own || document.createTextNode(node.data);
        if (text.data !== node.data) {
          text.data = node.data;
        }
        return text;
      }
      const element = own || document.importNode(node, false);
      if (!liveOf(node)) {
        changesOf(element).markup = node.outerHTML;
      }
      take(element, node);
      return element;
    });
    const wanted = new Set(nodes);
    for (const node of Array.from(live.childNodes).filter((one) => isPage(one) && !wanted.has(one) && !placed.has(one))) {
      if (node.nodeType === 1 && before.has(node) && keep(node)) {
        // What the script reads is still loaded, out of sight
        node.setAttribute(HIDDEN, '');
      }
      else {
        node.remove();
      }
    }
    const rank = new Map(nodes.map((node, index) => [node, index]));
    const kept = inPlace(Array.from(live.childNodes).filter((node) => wanted.has(node)), rank);
    let next = null;
    for (const node of nodes.slice().reverse()) {
      if (!kept.has(node)) {
        live.insertBefore(node, next);
      }
      next = node;
    }
    changes.children = nodes.length === originals.length && nodes.every((node, index) => node === originals[index]) ? null : { original: originals, applied: nodes };
  };

  const take = (live, target) => {
    live.removeAttribute(HIDDEN);
    answer(live, target);
    attributes(live, target);
    if (live.localName !== 'template') {
      children(live, target);
    }
  };
  take(document.documentElement, result);
  drawn.forEach((element) => element.render({ force: true }));
}

const today = () => {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
};

class DashboardScript {
  constructor(root) {
    assertDashboardScript(root);
    this.script = readScript(root);
    this.element = this.script.node.element;
    this.sources = readComponents(root, this.script).map((node) => node.element);
    this.observer = new MutationObserver(() => this.follow());
    this.sources.forEach((element) => this.observer.observe(element, { attributes: true, attributeFilter: ['data-state'] }));
    // (after the components, which ask their new query on the same change)
    this.unfollow = followDashboard((dashboard) => {
      this.unsubscribe?.();
      this.dashboard = dashboard;
      this.unsubscribe = dashboard.subscribe(() => setTimeout(() => this.follow(), 0));
      this.follow();
    });
  }

  // Runs once every answer is there: while a component loads or waits for a filter, the page stays as it is
  follow() {
    const states = this.sources.map((element) => element.dataset.state);
    if (this.stopped || !this.dashboard || states.some((state) => !['ready', 'empty', 'error'].includes(state))) {
      return;
    }
    const failed = this.sources.find((element) => element.dataset.state === 'error');
    if (failed) {
      this.stamp = null;
      this.show(new DashboardScriptError(`The dashboard script reads <${failed.localName} id="${failed.id}">, whose query failed.`));
      return;
    }
    const { filters, variables } = this.dashboard;
    const day = today();
    // (a component whose title the script changed draws again: the same answers, nothing to run)
    const stamp = JSON.stringify([day, this.sources.map((element) => [element.last_result?.rows, element.last_result?.columns]), filters.getAll(), filters.getDateRange(), filters.getOptions(), filters.getView(), variables]);
    if (stamp === this.stamp) {
      return;
    }
    this.stamp = stamp;
    try {
      this.run(day);
      showError(null);
    }
    catch (error) {
      this.show(error);
    }
  }

  run(day) {
    const { doc, live } = copyPage();
    const nodes = new Map();
    const original = treeOf(doc.documentElement, nodes);
    const found = follow(doc);
    const ids = this.sources.map((element) => element.id);
    withScript(this.script.code, this.element.nonce, (script) => runOn(script, { document: doc, dashboard: this.dashboard, day, ids, reads: this.script.reads }));
    const same = found();
    const { filters } = this.dashboard;
    const sources = Array.from(nodes).filter(([copy]) => this.sources.includes(live.get(copy))).map(([copy, node]) => ({ id: copy.id, node }));
    const taken = checkResult(treeOf(doc.documentElement), {
      original, sources, originalOf: (node) => nodes.get(same.get(node.element)) ?? null,
      state: { filters: filters.getAll(), dateRange: filters.getDateRange(), options: filters.getOptions() }, view: filters.getView(),
    });
    const loaded = new Map(this.sources.map((element) => [element.id, { id: element.id, spec: element.build_spec(), answer: element.last_result || {} }]));
    this.apply(doc, { live, same, answers: new Map(Array.from(taken, ([node, id]) => [node.element, loaded.get(id)])) });
  }

  apply(doc, { live, same = null, answers = new Map() }) {
    applyPage(doc.documentElement, {
      answers,
      liveOf: (node) => live.get(same?.get(node) ?? node),
      keep: (element) => [element, ...Array.from(element.querySelectorAll('*'))].some((one) => one === this.element || this.sources.includes(one) || READ_BEFORE.test(one.localName)),
    });
  }

  // The error of the script, at the top of the page: the page is then the one that was written
  show(error) {
    const { doc, live } = copyPage();
    this.apply(doc, { live });
    showError(error);
  }

  stop() {
    this.stopped = true;
    this.observer.disconnect();
    this.unfollow();
    this.unsubscribe?.();
    this.show(null);
  }
}

function showError(error) {
  document.getElementById(ERROR)?.remove();
  if (error) {
    const message = document.createElement('p');
    message.id = ERROR;
    message.setAttribute('role', 'alert');
    message.textContent = error.message;
    message.style.cssText = 'color: var(--bic-error, #c62a1f); border: 1px solid currentColor; border-radius: var(--bic-radius, .25rem); padding: .5em .75em; margin: 0; overflow-wrap: anywhere;';
    document.body.prepend(message);
    console.error(error.message);
  }
}

let current = null;

// Starts the script of the page, when it has one; the one before is stopped (a page that changed without reloading)
export function startDashboardScript() {
  const element = document.querySelector(`script[type="${SCRIPT_TYPE}"]`);
  if (current && current.element === element && current.sources.every((source) => source.isConnected)) {
    return;
  }
  current?.stop();
  current = null;
  if (!element) {
    return;
  }
  try {
    current = new DashboardScript(treeOf(document.documentElement));
  }
  catch (error) {
    showError(error);
  }
}
