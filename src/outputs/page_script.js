// The page script in the outputs: the answers it reads are in the plan, and the render applies what it wrote to the
// tree of the document (tree.js) before anything reads it. Pure module: what runs the script is given (page_script_node.js
// on a server, src/page_script_dom.js in the tabs of a page).
import { PageScriptError, SLOT, answerFrom, assertPageScript, callOf, checkOperation, checkSlot, readComponents, readScript } from '../page_script.js';
import { elements, parseTree } from './tree.js';
import { componentName, scopeDocument } from './kinds.js';
import { componentQueries } from './plan.js';
import { queryKey } from './key.js';

// The script of a document and the queries it needs: { script, sources: [{ id, node, spec, key }] }, or null
export function scriptPlan(root, state) {
  if (!Array.from(elements(root)).some((node) => node.tag === SLOT || node.tag === 'script' || 'from' in node.attrs)) {
    return null;
  }
  assertPageScript(root);
  const script = readScript(root);
  return script && {
    script,
    sources: readComponents(root, script).map((node) => {
      const { spec } = componentQueries(node, state)[0];
      return { id: node.attrs.id, node, spec, key: queryKey(spec) };
    }),
  };
}

const byId = (root, id) => Array.from(elements(root)).find((node) => node.attrs.id === id) ?? null;

// Runs the script of a tree on the answers, and writes what it says in the tree, in place
// options: { answers, errors, state, today, lang, run(code, input), validate(html) -> its first error or null, scope }
export async function applyPageScript(root, { answers, errors = {}, state, today, lang, run, validate = () => null, scope = {} }) {
  const plan = scriptPlan(root, state);
  if (!plan) {
    return;
  }
  const loaded = new Map();
  for (const { id, node, spec, key } of plan.sources) {
    const answer = answers[key];
    if (!answer || errors[key]) {
      throw new PageScriptError(`The page script reads ${componentName(node)}, ${errors[key] ? `whose query failed (${errors[key].message || 'refused'})` : `which has no answer (key ${key}): run the plan of this document again`}.`);
    }
    loaded.set(id, { id, spec, answer });
  }
  const { script } = plan;
  const operations = await run(script.code, {
    date: today, lang, reads: script.reads ? script.reads.join(' ') : null,
    rows: Object.fromEntries(Array.from(loaded).map(([id, { answer }]) => [id, answer.rows || []])),
  });
  const ids = Array.from(loaded.keys());
  for (const operation of operations) {
    const { op, id, value } = operation;
    const node = byId(root, id);
    checkOperation(operation, node);
    if (op === 'hide') {
      node.hidden = true;
    }
    else if (op === 'text') {
      node.children = [{ tag: '#text', text: value, offset: node.offset, parent: node }];
    }
    else if (op === 'fill') {
      const slot = scopeDocument(parseTree(value), scope);
      checkSlot(id, slot, ids);
      const invalid = validate(value);
      if (invalid) {
        throw new PageScriptError(`${callOf('fill', id)}: ${invalid}`);
      }
      node.children = slot.children;
      slot.children.forEach((child) => {
        child.parent = node;
      });
      for (const child of elements(slot)) {
        child.offset = node.offset;
        if (child.attrs.from) {
          const source = loaded.get(child.attrs.from);
          const { spec } = componentQueries(child, state)[0];
          // The answer it draws, and the mode of its source (its totals, its comparison: nothing asks a query)
          child.answer = { spec, ...answerFrom(spec, source, { tag: child.tag }) };
        }
      }
    }
    else {
      node.attrs[op] = value;
      // (a figure of the answers in a title is not one typed in the page: check.js)
      (node.scripted ||= new Set()).add(op);
    }
  }
}
