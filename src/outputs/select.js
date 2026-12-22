// What each output of a document takes: its tag (<output-email>...), the elements its `include` selects, minus what
// `for` keeps out. Pure module, browser and Node.
//
//   const root = parseTree(html);
//   const outputs = readOutputs(root);            // [{ node, tag, kind, id, attrs, name }]
//   const { nodes, problems } = selection(root, outputs[0]);
import { elements, ancestors } from './tree.js';
import { parseSelectors, matches } from './selector.js';
import { OUTPUT_TAGS, FOR_WORDS, isContent } from './kinds.js';

// The output tags of a document, in its order
export function readOutputs(root) {
  const outputs = [];
  for (const node of elements(root)) {
    if (Object.hasOwn(OUTPUT_TAGS, node.tag)) {
      const id = (node.attrs.id || '').trim() || null;
      outputs.push({ node, tag: node.tag, kind: OUTPUT_TAGS[node.tag], id, attrs: node.attrs, name: id || OUTPUT_TAGS[node.tag] });
    }
  }
  return outputs;
}

// The words of `for="xlsx, #data"`: { kinds: ['xlsx'], ids: ['data'], unknown: [] }
export function parseFor(value) {
  const words = String(value ?? '').split(/[\s,]+/).filter(Boolean);
  return {
    kinds: words.filter((word) => FOR_WORDS.includes(word.toLowerCase())).map((word) => word.toLowerCase()),
    ids: words.filter((word) => word.startsWith('#') && word.length > 1).map((word) => word.slice(1)),
    unknown: words.filter((word) => !FOR_WORDS.includes(word.toLowerCase()) && !(word.startsWith('#') && word.length > 1)),
  };
}

// `for` on a native element means something else (<label for="...">)
const takesFor = (node) => node.tag !== 'label' && node.tag !== 'output' && Object.hasOwn(node.attrs || {}, 'for');

// Is `node` for this output (an output, or { kind: 'dashboard' })? Its own `for` and those of its ancestors
export function blockedBy(node, output) {
  for (const element of [node, ...ancestors(node)]) {
    if (takesFor(element)) {
      const { kinds, ids } = parseFor(element.attrs.for);
      if (!kinds.includes(output.kind) && !(output.id && ids.includes(output.id))) {
        return element;
      }
    }
  }
  return null;
}

// (hidden: by the dashboard script)
export const allowedIn = (node, output) => !node.hidden && !blockedBy(node, output);

// The elements written with `for`, in document order
export function forElements(root) {
  return Array.from(elements(root)).filter(takesFor);
}

// A wrapper of the page, never content itself: its children are
const WRAPPERS = new Set(['html', 'body', 'bi-dashboard']);

// The content of the document at its top: the children of the root, of <html>, <body> and <bi-dashboard>
export function topContent(root) {
  const out = [];
  const walk = (node) => {
    for (const child of node.children || []) {
      if (child.tag === '#text') {
        if (child.text.trim() && node !== root) {
          out.push(child);
        }
      }
      else if (WRAPPERS.has(child.tag)) {
        walk(child);
      }
      else if (isContent(child)) {
        out.push(child);
      }
    }
  };
  walk(root);
  return out;
}

// Inside a non-content element (a template, a script) or an output tag
const hidden = (node) => [...ancestors(node)].some((parent) => !isContent(parent) && !WRAPPERS.has(parent.tag));

// The elements an output takes, in document order, and the problems of its `include`:
// { nodes, problems: [{ code, node?, selector?, message }] }
export function selection(root, output) {
  const include = output.attrs.include;
  const problems = [];
  if (include === undefined) {
    return { nodes: topContent(root).filter((node) => node.tag === '#text' || allowedIn(node, output)), problems };
  }
  const { selectors, error } = parseSelectors(include);
  if (error) {
    problems.push({ code: 'output-selector', selector: error.text, reason: error.reason });
    return { nodes: [], problems };
  }
  const candidates = Array.from(elements(root)).filter((node) => isContent(node) && !WRAPPERS.has(node.tag) && !hidden(node));
  const chosen = new Set();
  for (const selector of selectors) {
    const found = candidates.filter((node) => matches(node, selector));
    if (!found.length) {
      problems.push({ code: 'output-selector-empty', selector: selector.text });
      continue;
    }
    for (const node of found) {
      const blocker = blockedBy(node, output);
      if (blocker) {
        problems.push({ code: 'output-for-conflict', selector: selector.text, node, blocker });
      }
      else {
        chosen.add(node);
      }
    }
  }
  // Document order; an element whose ancestor is taken comes with it
  const nodes = candidates.filter((node) => chosen.has(node) && ![...ancestors(node)].some((parent) => chosen.has(parent)));
  return { nodes, problems };
}

// Every element of a selection and their descendants that the output keeps, in document order
export function* selected(nodes, output) {
  for (const node of nodes) {
    if (node.tag === '#text' || !allowedIn(node, output)) {
      continue;
    }
    yield node;
    for (const child of elements(node)) {
      if (isContent(child) && allowedIn(child, output) && ![...ancestors(child)].some((parent) => parent !== node && !isContent(parent))) {
        yield child;
      }
    }
  }
}
