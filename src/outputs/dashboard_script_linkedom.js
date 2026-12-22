// The document of the dashboard script on a server: linkedom, an implementation of the DOM in JavaScript, inside QuickJS. With it,
// the code the page runs too (src/dashboard_script_run.js, src/dashboard_read.js). scripts/build.mjs bundles this file as
// dist/dashboard-script-vm.js, a text the thread evaluates (dashboard_script_vm.js): never loaded by a page.
import './dashboard_script_globals.js';
import { parseHTML } from 'linkedom';
import { dashboardReaders } from '../dashboard_read.js';
import { refuseMembers, start, unmark } from '../dashboard_script_run.js';

// What linkedom lacks of the DOM a script writes with
function complete(document, HTMLElement) {
  const define = (name, descriptor) => name in HTMLElement.prototype || Object.defineProperty(HTMLElement.prototype, name, { configurable: true, ...descriptor });
  Object.defineProperty(HTMLElement.prototype, 'innerText', { configurable: true, get() { return this.textContent; }, set(text) { this.textContent = text; } });
  const children = (element, ...names) => Array.from(element.children).filter((child) => names.includes(child.localName));
  const all = (element, ...names) => (['table'].includes(element.localName) ? children(element, 'thead', 'tbody', 'tfoot').flatMap((part) => children(part, ...names)).concat(children(element, ...names)) : children(element, ...names));
  const put = (parent, child, list, index) => {
    if (index < -1 || index > list.length) {
      throw new RangeError(`The index ${index} is not one of the ${list.length} rows or cells`);
    }
    if (index === -1 || index === list.length) {
      parent.append(child);
    }
    else {
      list[index].before(child);
    }
    return child;
  };
  const section = (tag, before) => function make() {
    const found = children(this, tag)[0];
    if (found && tag !== 'tbody') {
      return found;
    }
    const made = document.createElement(tag);
    const next = Array.from(this.children).find((child) => before.includes(child.localName));
    if (next) {
      next.before(made);
    }
    else {
      this.append(made);
    }
    return made;
  };
  define('rows', { get() { return all(this, 'tr'); } });
  define('cells', { get() { return children(this, 'td', 'th'); } });
  define('tBodies', { get() { return children(this, 'tbody'); } });
  define('tHead', { get() { return children(this, 'thead')[0] ?? null; } });
  define('tFoot', { get() { return children(this, 'tfoot')[0] ?? null; } });
  define('caption', { get() { return children(this, 'caption')[0] ?? null; } });
  define('createCaption', { value: section('caption', ['caption', 'colgroup', 'thead', 'tbody', 'tfoot', 'tr']) });
  define('createTHead', { value: section('thead', ['thead', 'tbody', 'tfoot', 'tr']) });
  define('createTBody', { value: section('tbody', ['tfoot']) });
  define('createTFoot', { value: section('tfoot', []) });
  define('insertRow', {
    value(index = -1) {
      const rows = this.rows;
      const row = document.createElement('tr');
      if (this.localName !== 'table' || !rows.length || index === -1) {
        const parent = this.localName !== 'table' ? this : rows.length ? rows.at(-1).parentNode : this.tBodies.at(-1) ?? this.createTBody();
        return put(parent, row, this.localName === 'table' ? [] : rows, this.localName === 'table' ? -1 : index);
      }
      return put(null, row, rows, index);
    },
  });
  define('insertCell', { value(index = -1) { return put(this, document.createElement('td'), this.cells, index); } });
  define('deleteRow', { value(index) { this.rows.at(index).remove(); } });
  define('deleteCell', { value(index) { this.cells.at(index).remove(); } });
}

// input: { html, day, state: { filters, dateRange, options } }. Returns what drives the script (start of
// dashboard_script_run.js), in JSON texts, and html(), the page it leaves
globalThis.openDashboardScript = (script, input, formatText) => {
  const { document, HTMLElement } = parseHTML(input.html);
  complete(document, HTMLElement);
  const mark = unmark(document);
  const run = start(script, { document, dashboard: dashboardReaders({ state: () => input.state, formatText }), day: input.day, prepare: (refuse) => refuseMembers(document, refuse) });
  return {
    take: () => JSON.stringify(run.take()),
    answer: (results) => run.answer(JSON.parse(results)),
    state() {
      const { done, error } = run.state();
      return JSON.stringify({ done, ...(error === undefined ? {} : { error: error !== null && typeof error === 'object' ? { name: error.name, message: String(error.message), stack: String(error.stack) } : { message: String(error) } }) });
    },
    html() {
      mark();
      return document.toString();
    },
  };
};
