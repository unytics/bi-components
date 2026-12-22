// The page script in the page: run once the answers it reads are there, and again when they change (a filter, a new
// variable), always on the page as it was written. Its code runs in an inline <script>, never through eval: the policy of a
// sandboxed frame (buildCsp of connectors/host-bridge.js) allows the one and refuses the other, and adds nothing here.
// Every other rule of the frame (no network, no origin) holds for it as for any script of the page.
import { ALLOWED, PageScriptError, SCRIPT_TYPE, SOURCE_NAME, answerFrom, assertPageScript, checkOperation, checkSlot, failure, readComponents, readScript, wrap } from './page_script.js';
import { formatValue } from './format.js';
import { localeOf } from './i18n.js';

// What an element was before the script: { attrs: { name: value or null }, nodes: its children or null }. On the element, by a
// symbol two bundles share: the tabs of the outputs (outputs/ui.js) read the original page
export const ORIGINAL = Symbol.for('bic.page_script');
const HIDDEN = 'data-bic-hidden';
const TAKE = '__bic_page_script';

// The names of the window a script must not see
function maskedNames(win) {
  const names = new Set(['eval', 'Function', 'globalThis', 'require', 'process']);
  for (let object = win; object; object = Object.getPrototypeOf(object)) {
    for (const name of Object.getOwnPropertyNames(object)) {
      if (/^[A-Za-z_$][\w$]*$/.test(name) && !name.startsWith('__') && !ALLOWED.includes(name)) {
        names.add(name);
      }
    }
  }
  return Array.from(names);
}

// (code, input) -> its operations: the same as runPageScript of outputs/page_script_node.js, in this page.
// format(value, name): formatValue in the locale of the page. A script that never ends blocks the page: nothing can stop it here.
export function runInPage(code, input, { format = (value, name) => formatValue(value, name ?? undefined, { locale: input.lang }), nonce = '' } = {}) {
  const win = window;
  let operations = null;
  let error = null;
  win[TAKE] = (script) => {
    try {
      operations = JSON.parse(script(JSON.stringify(input), (value, name) => String(format(value, name)), Date, Math));
    }
    catch (thrown) {
      error = failure({ name: thrown?.name, message: thrown?.message ?? String(thrown), stack: thrown?.stack, line: thrown?.line ?? null });  // (line: WebKit, whose stack names the document)
    }
  };
  // A syntax error is said by the window only
  const listen = (event) => {
    // (Safari keeps the message and the line to itself in a sandboxed frame: "Script error.")
    const message = String(event.message).replace(/^(Uncaught )?SyntaxError: /, '');
    error ||= failure({ name: 'SyntaxError', message: /^Script error/.test(message) ? 'this browser does not say where in a sandboxed frame: another browser, or the outputs, say it' : message, line: event.lineno || null });
    event.preventDefault();
  };
  win.addEventListener('error', listen);
  const element = document.createElement('script');
  element.nonce = nonce;
  element.textContent = `${TAKE}(${wrap(code, maskedNames(win))})\n//# sourceURL=${SOURCE_NAME}`;
  document.head.append(element);
  element.remove();
  win.removeEventListener('error', listen);
  delete win[TAKE];
  if (error) {
    throw error;
  }
  if (!operations) {
    throw new PageScriptError("The page script did not run: the Content Security Policy of the page refuses inline scripts. Allow them ('unsafe-inline', or a nonce on the script).");
  }
  return operations;
}

// An element and what it holds as a tree of outputs/tree.js: what the checks read
const treeOf = (element, parent = null) => {
  const node = { tag: element.localName || '#root', attrs: {}, children: [], parent, element };
  for (const { name, value } of Array.from(element.attributes || [])) {
    node.attrs[name] = value;
  }
  node.children = Array.from(element.childNodes).filter((child) => child.nodeType === 1 || child.nodeType === 3)
    .map((child) => (child.nodeType === 3 ? { tag: '#text', text: child.data, parent: node } : treeOf(child, node)));
  return node;
};

const today = () => {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
};

class PageScript {
  constructor(root) {
    assertPageScript(root);
    this.script = readScript(root);
    this.touched = [];  // the elements it changed
    this.slots = new Map();  // element -> the markup it was filled with
    this.sources = readComponents(root, this.script).map((node) => node.element);
    // A slot sits outside what the script reads, and a component it fills is never read
    this.observer = new MutationObserver(() => this.follow());
    this.sources.forEach((element) => this.observer.observe(element, { attributes: true, attributeFilter: ['data-state'] }));
    this.follow();
  }

  // Runs once every answer is there: a component that loads or waits for a filter keeps the page as it is
  follow() {
    const states = this.sources.map((element) => element.dataset.state);
    if (states.some((state) => !['ready', 'empty', 'error'].includes(state))) {
      return;
    }
    const failed = this.sources.find((element) => element.dataset.state === 'error');
    if (failed) {
      this.stamp = null;
      this.show(new PageScriptError(`The page script reads <${failed.localName} id="${failed.id}">, whose query failed.`));
      return;
    }
    const input = {
      date: today(), lang: document.documentElement.lang || 'en', reads: this.script.reads ? this.script.reads.join(' ') : null,
      rows: Object.fromEntries(this.sources.map((element) => [element.id, element.last_result?.rows || []])),
    };
    // (a component whose title the script changed draws again: the same answers, nothing to run)
    const stamp = JSON.stringify([input, this.sources.map((element) => element.last_result?.columns)]);
    if (stamp === this.stamp) {
      return;
    }
    this.stamp = stamp;
    try {
      const { element } = this.script.node;
      const operations = runInPage(this.script.code, input, { nonce: element.nonce, format: (value, name) => formatValue(value, name ?? undefined, { locale: localeOf(document.documentElement) }) });
      this.apply(operations);
      this.show(null);
    }
    catch (error) {
      this.show(error);
    }
  }

  keep(element) {
    if (!element[ORIGINAL]) {
      element[ORIGINAL] = { attrs: {}, nodes: null };
      this.touched.push(element);
    }
    return element[ORIGINAL];
  }

  set(element, name, value) {
    const { attrs } = this.keep(element);
    if (!Object.hasOwn(attrs, name)) {
      attrs[name] = element.getAttributeNode(name)?.value ?? null;
    }
    if (element.getAttributeNode(name)?.value !== value) {
      element.setAttribute(name, value);
    }
  }

  replace(element, nodes) {
    const original = this.keep(element);
    original.nodes ||= Array.from(element.childNodes);
    element.replaceChildren(...nodes);
  }

  // The page as it was written. kept: attributes and slots the next operations write again, left as they are
  restore(attributes = new Set(), slots = new Map()) {
    for (const element of this.touched) {
      const { attrs, nodes } = element[ORIGINAL];
      for (const [name, value] of Object.entries(attrs)) {
        if (attributes.has(`${element.id} ${name}`)) {
          continue;
        }
        if (value === null) {
          element.removeAttribute(name);
        }
        else {
          element.setAttribute(name, value);
        }
      }
      if (nodes && !slots.has(element.id)) {
        element.replaceChildren(...nodes);
        this.slots.delete(element);
      }
    }
    this.touched = this.touched.filter((element) => {
      const { attrs } = element[ORIGINAL];
      Object.keys(attrs).filter((name) => !attributes.has(`${element.id} ${name}`)).forEach((name) => delete attrs[name]);
      const kept = Object.keys(attrs).length || slots.has(element.id);
      if (!kept) {
        delete element[ORIGINAL];
      }
      return kept;
    });
  }

  apply(operations) {
    const loaded = new Map(this.sources.map((element) => [element.id, { id: element.id, spec: element.build_spec(), answer: element.last_result || {} }]));
    // A slot filled with the same markup keeps its components, which take the new answers: no flash
    const slots = new Map(operations.filter(({ op, id, value }) => op === 'fill' && this.slots.get(document.getElementById(id)) === value).map(({ id, value }) => [id, value]));
    this.restore(new Set(operations.filter(({ op }) => ['title', 'hide'].includes(op)).map(({ op, id }) => `${id} ${op === 'hide' ? HIDDEN : op}`)), slots);
    try {
      for (const operation of operations) {
        const { op, id, value } = operation;
        const element = document.getElementById(id);
        checkOperation(operation, element && { tag: element.localName, attrs: Object.fromEntries(Array.from(element.attributes).map((one) => [one.name, one.value])) });
        if (op === 'hide') {
          this.set(element, HIDDEN, '');
        }
        else if (op === 'text') {
          this.replace(element, [document.createTextNode(value)]);
        }
        else if (op === 'fill') {
          this.fill(element, value, loaded, slots.has(id));
        }
        else if (!element.localName.startsWith('output-')) {
          // (the title and the subject of an output show in its tab, which runs the script itself)
          this.set(element, op, value);
        }
      }
    }
    catch (error) {
      this.restore();
      throw error;
    }
  }

  fill(slot, html, loaded, same) {
    if (same) {
      for (const element of Array.from(slot.querySelectorAll('[from]')).filter((one) => one.loaded_from)) {
        element.loaded_from = loaded.get(element.getAttribute('from'));
        element.render({ force: true });
      }
      return;
    }
    const template = document.createElement('template');
    template.innerHTML = html;
    checkSlot(slot.id, treeOf(template.content), Array.from(loaded.keys()));
    const content = document.importNode(template.content, true);
    for (const element of content.querySelectorAll('[from]')) {
      // Read by the component (components/base_chart.js) when it asks its query
      element.loaded_from = loaded.get(element.getAttribute('from'));
    }
    this.replace(slot, Array.from(content.childNodes));
    this.slots.set(slot, html);
  }

  // The error of the script, at the top of the page: the page is then the one that was written
  show(error) {
    showError(error);
    if (error) {
      this.restore();
    }
  }

  stop() {
    this.observer.disconnect();
    this.show(null);
    this.restore();
  }
}

const ERROR = 'bic-page-script-error';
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
export function startPageScript() {
  const element = document.querySelector(`script[type="${SCRIPT_TYPE}"]`);
  const slot = document.querySelector('script-slot');
  if (current && current.script.node.element === element && current.sources.every((source) => source.isConnected)) {
    return;
  }
  current?.stop();
  current = null;
  if (!element && !slot) {
    return;
  }
  try {
    const root = treeOf(document.body);
    assertPageScript(root);
    current = element ? new PageScript(root) : null;
  }
  catch (error) {
    showError(error);
  }
}
