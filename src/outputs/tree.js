// The tree of a document, for the outputs: elements with their attributes, their children and where they start
// (`offset`, for the line of a message). Pure module: no DOM, browser and Node. Read as dashboardFromHtml
// (src/dashboard_json.js) reads a dashboard: comments left out, an element not closed is closed by its parent or at
// the end, the text of <script>, <style> and <source-view> kept as it is.
//
//   const root = parseTree('<section id="kpis"><h2>Key figures</h2>...</section>');
//   root.children[0]  -> { tag: 'section', attrs: { id: 'kpis' }, children: [...], offset: 0, parent: root }
//
// python/src/bi_components/outputs/_tree.py is the same parser, line for line: the validator gives the same
// messages in both languages (tests/fixtures/validate_dashboard.json).
import { decodeEntities } from '../validate.js';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'source-view', 'textarea', 'title']);
const OPEN = /<([A-Za-z][^\s/>]*)/y;
const CLOSE = /<\/([A-Za-z][^\s/>]*)[^>]*>/y;
const PAIR = /([^\s/>=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/y;

export function parseTree(html) {
  const text = String(html ?? '');
  const root = { tag: '#root', attrs: {}, children: [], offset: 0, parent: null };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  const addText = (value, offset) => {
    if (value) {
      top().children.push({ tag: '#text', text: decodeEntities(value), offset, parent: top() });
    }
  };
  let position = 0;
  while (position < text.length) {
    const start = text.indexOf('<', position);
    if (start === -1) {
      addText(text.slice(position), position);
      break;
    }
    if (text.startsWith('<!--', start)) {
      addText(text.slice(position, start), position);
      const end = text.indexOf('-->', start + 2);
      position = end === -1 ? text.length : end + 3;
      continue;
    }
    if (text.startsWith('<!', start) || text.startsWith('<?', start)) {
      addText(text.slice(position, start), position);
      const end = text.indexOf('>', start);
      position = end === -1 ? text.length : end + 1;
      continue;
    }
    CLOSE.lastIndex = start;
    const close = CLOSE.exec(text);
    if (close) {
      addText(text.slice(position, start), position);
      const name = close[1].toLowerCase();
      const index = stack.map((item) => item.tag).lastIndexOf(name);
      if (index > 0) {
        stack.length = index;
      }
      position = CLOSE.lastIndex;
      continue;
    }
    OPEN.lastIndex = start;
    const open = OPEN.exec(text);
    if (!open) {
      // A "<" of the text: kept with it
      const next = text.indexOf('<', start + 1);
      addText(text.slice(position, next === -1 ? text.length : next), position);
      position = next === -1 ? text.length : next;
      continue;
    }
    addText(text.slice(position, start), position);
    const tag = open[1].toLowerCase();
    const node = { tag, attrs: {}, children: [], offset: start, parent: top() };
    let cursor = OPEN.lastIndex;
    let selfClosed = false;
    while (cursor < text.length) {
      const char = text[cursor];
      if (char === '>') {
        cursor += 1;
        break;
      }
      if (char === '/' && text[cursor + 1] === '>') {
        selfClosed = true;
        cursor += 2;
        break;
      }
      PAIR.lastIndex = cursor;
      const pair = /\s|\/|=/.test(char) ? null : PAIR.exec(text);
      if (!pair) {
        cursor += 1;
        continue;
      }
      const name = pair[1].toLowerCase();
      const value = pair[2] ?? pair[3] ?? pair[4] ?? null;
      if (!Object.hasOwn(node.attrs, name)) {
        node.attrs[name] = value === null ? '' : decodeEntities(value);
      }
      cursor = PAIR.lastIndex;
    }
    position = cursor;
    top().children.push(node);
    if (VOID.has(tag) || selfClosed) {
      continue;
    }
    if (RAW.has(tag)) {
      const closing = new RegExp(`</${tag}(?![\\w-])[^>]*>`, 'ig');
      closing.lastIndex = position;
      const end = closing.exec(text);
      const content = text.slice(position, end ? end.index : text.length);
      if (content) {
        node.children.push({ tag: '#text', text: tag === 'script' || tag === 'style' ? content : decodeEntities(content), offset: position, parent: node });
      }
      position = end ? closing.lastIndex : text.length;
      continue;
    }
    stack.push(node);
  }
  return root;
}

// The elements of a tree, in document order (the root left out)
export function* elements(node) {
  for (const child of node.children || []) {
    if (child.tag !== '#text') {
      yield child;
      yield* elements(child);
    }
  }
}

// The ancestors of a node, the closest first (the root left out)
export function* ancestors(node) {
  for (let parent = node.parent; parent && parent.tag !== '#root'; parent = parent.parent) {
    yield parent;
  }
}

// The text of a node and its descendants, spaces collapsed
export function textOf(node) {
  if (node.tag === '#text') {
    return node.text;
  }
  if (['script', 'style', 'template'].includes(node.tag)) {
    return '';
  }
  return (node.children || []).map(textOf).join('');
}

export const clean = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

// Line of an offset, counted from 1
export function lineOf(html, offset) {
  let line = 1;
  const text = String(html ?? '');
  for (let index = text.indexOf('\n'); index !== -1 && index < offset; index = text.indexOf('\n', index + 1)) {
    line += 1;
  }
  return line;
}
