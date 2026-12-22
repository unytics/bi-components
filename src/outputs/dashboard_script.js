// The dashboard script in the outputs: the answers it reads are in the plan, and the render reads the page it leaves in place
// of the one it was given. Pure module: what runs the script is given (dashboard_script_node.js on a server,
// src/dashboard_script_dom.js in the tabs of a page).
import { DashboardScriptError, answerFrom, assertDashboardScript, checkResult, readComponents, readScript } from '../dashboard_script.js';
import { escapeHtml } from '../format.js';
import { elements, parseTree } from './tree.js';
import { componentName, scopeDocument } from './kinds.js';
import { componentQueries } from './plan.js';
import { queryKey } from './key.js';
import { withViewDefaults } from './view_defaults.js';

// The script of a document and the queries it needs: { script, sources: [{ id, node, spec, key }] }, or null
export function scriptPlan(root, state) {
  if (!Array.from(elements(root)).some((node) => node.tag === 'script' || 'from' in node.attrs)) {
    return null;
  }
  assertDashboardScript(root);
  const script = readScript(root);
  return script && {
    script,
    sources: readComponents(root, script).map((node) => {
      const { spec } = componentQueries(node, state)[0];
      return { id: node.attrs.id, node, spec, key: queryKey(spec) };
    }),
  };
}

// The number of an element in the page given to the script: how the element of the page it leaves is known again.
// The script does not see it (dashboard_script_linkedom.js, dashboard_script_dom.js)
const MARK = 'data-bic-n';
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

// A tree as HTML, each element marked with its rank in `nodes`
function pageHtml(root) {
  const nodes = [];
  const write = (node) => {
    if (node.tag === '#text') {
      return ['script', 'style'].includes(node.parent?.tag) ? node.text : escapeHtml(node.text);
    }
    nodes.push(node);
    const attributes = Object.entries(node.attrs).map(([name, value]) => ` ${name}="${escapeHtml(value)}"`).join('');
    const start = `<${node.tag} ${MARK}="${nodes.length - 1}"${attributes}>`;
    return VOID.has(node.tag) ? start : `${start}${node.children.map(write).join('')}</${node.tag}>`;
  };
  const all = Array.from(elements(root));
  const [html, body] = ['html', 'body'].map((tag) => all.find((node) => node.tag === tag));
  // A fragment gets the page around it a browser gives it
  const text = body ? root.children.map(write).join('') : `<html${html?.attrs.lang ? ` lang="${escapeHtml(html.attrs.lang)}"` : ''}><head></head><body>${(html || root).children.map(write).join('')}</body></html>`;
  return { html: `<!DOCTYPE html>${text}`, nodes };
}

// The page as a script reads it, before the view is resolved (withViewDefaults), or null for a page without a script
export const scriptPage = (root) => (readScript(root) ? pageHtml(root) : null);

const shows = (node) => !('hidden' in node.attrs) && !/(^|;)\s*display\s*:\s*none/i.test(node.attrs.style || '');

// Runs the script of a page on the answers, and returns the tree of the page it leaves (root, without a script)
// options: { page (scriptPage), answers, errors, state, today, lang, run(code, input), validate(html) -> its errors, scope }
export async function applyDashboardScript(root, { page, answers, errors = {}, state, today, lang, run, validate = null, scope = {} }) {
  const plan = scriptPlan(root, state);
  if (!plan) {
    return root;
  }
  const loaded = new Map();
  for (const { id, node, spec, key } of plan.sources) {
    const answer = answers[key];
    if (!answer || errors[key]) {
      throw new DashboardScriptError(`The dashboard script reads ${componentName(node)}, ${errors[key] ? `whose query failed (${errors[key].message || 'refused'})` : `which has no answer (key ${key}): run the plan of this document again`}.`);
    }
    loaded.set(id, { id, spec, answer });
  }
  const { script } = plan;
  const html = await run(script.code, {
    html: page.html, day: today, lang, reads: script.reads, ids: Array.from(loaded.keys()),
    answers: Object.fromEntries(Array.from(loaded, ([id, { answer }]) => [id, { columns: answer.columns, rows: answer.rows || [] }])),
    state: { filters: state.filters, dateRange: state.dateRange, options: state.options },
  });
  const result = scopeDocument(withViewDefaults(parseTree(html)), scope);
  const originals = new Map();
  for (const node of elements(result)) {
    const original = page.nodes[node.attrs[MARK] ?? -1] ?? null;
    delete node.attrs[MARK];
    originals.set(node, original);
    // Where it is in the document, for the line of a message: that of the script, for what the script added
    node.offset = original?.offset ?? script.node.offset;
    node.children.filter((child) => child.tag === '#text').forEach((child) => { child.offset = node.offset; });
    node.hidden = !shows(node);
    if (original && node.tag.startsWith('output-')) {
      // (a figure of the answers in a title is not one typed in the page: check.js)
      node.scripted = new Set(Object.keys(node.attrs).filter((name) => node.attrs[name] !== original.attrs[name]));
    }
  }
  const taken = checkResult(result, { original: root, originalOf: (node) => originals.get(node), sources: plan.sources, state, view: {} });
  for (const [node, from] of taken) {
    const { spec } = componentQueries(node, state)[0];
    node.answer = { spec, ...answerFrom(spec, loaded.get(from), { tag: node.tag }) };
  }
  if (validate) {
    const clean = (text) => text.replace(/ data-bic-n="\d+"/g, '');
    const before = new Set(validate(clean(page.html)));
    const added = validate(clean(html)).find((message) => !before.has(message));
    if (added) {
      throw new DashboardScriptError(`The page the dashboard script leaves: ${added}`);
    }
  }
  return result;
}
