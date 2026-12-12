// The selectors of `include` (an output tag takes these parts of the document): a subset of CSS, read and matched
// without a DOM, on the tree of tree.js. Pure module, browser and Node; python/src/bi_components/outputs/_tree.py
// is the same, so that both validators give the same messages.
//
//   type (bar-chart, section), #id, .class, [attr], [attr="value"], compounds (section.kpi, bar-chart[horizontal])
//   and the descendant combinator (#detail bar-chart). No pseudo-class, no >, +, ~ nor *.
//
//   parseSelectors('#kpis, #detail bar-chart') -> { selectors: [[{ tag, id, classes, attrs }], [...]], error: null }

const NAME = /^-?[A-Za-z_][\w-]*/;

// One compound: tag, then #id, .class and [attr] in any order. { compound, rest } or { error }
function compound(text) {
  const part = { tag: null, id: null, classes: [], attrs: [] };
  let rest = text;
  const name = rest.match(NAME);
  if (name) {
    part.tag = name[0].toLowerCase();
    rest = rest.slice(name[0].length);
  }
  while (rest && !/^\s/.test(rest)) {
    const char = rest[0];
    if (char === '#' || char === '.') {
      const word = rest.slice(1).match(NAME);
      if (!word) {
        return { error: `"${char}" must be followed by a name` };
      }
      if (char === '#') {
        part.id = word[0];
      }
      else {
        part.classes.push(word[0]);
      }
      rest = rest.slice(1 + word[0].length);
    }
    else if (char === '[') {
      const match = rest.match(/^\[\s*([A-Za-z_][\w-]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([\w-]+))\s*)?\]/);
      if (!match) {
        return { error: `"${rest.slice(0, 20)}" is not [attr] or [attr="value"]` };
      }
      part.attrs.push({ name: match[1].toLowerCase(), value: match[2] ?? match[3] ?? match[4] ?? null });
      rest = rest.slice(match[0].length);
    }
    else {
      return { error: `"${char}" is not supported` };
    }
  }
  if (!part.tag && !part.id && !part.classes.length && !part.attrs.length) {
    return { error: 'an empty selector' };
  }
  return { compound: part, rest };
}

// One selector: compounds separated by spaces (descendant). { selector } or { error }
function selector(text) {
  const parts = [];
  let rest = text.trim();
  while (rest) {
    if (/^[>+~*:]/.test(rest)) {
      return { error: `"${rest[0]}" is not supported` };
    }
    const read = compound(rest);
    if (read.error) {
      return read;
    }
    parts.push(read.compound);
    rest = read.rest.trim();
  }
  return parts.length ? { selector: parts } : { error: 'an empty selector' };
}

// The list of `include`: { selectors: [{ text, parts }], error: null } or { selectors: [], error: { text, reason } }
export function parseSelectors(value) {
  const texts = String(value ?? '').split(',').map((text) => text.trim());
  if (!texts.some(Boolean)) {
    return { selectors: [], error: { text: String(value ?? ''), reason: 'an empty list' } };
  }
  const selectors = [];
  for (const text of texts) {
    const read = text ? selector(text) : { error: 'an empty selector' };
    if (read.error) {
      return { selectors: [], error: { text, reason: read.error } };
    }
    selectors.push({ text, parts: read.selector });
  }
  return { selectors, error: null };
}

function matchesCompound(node, part) {
  if (!node || node.tag === '#root' || node.tag === '#text') {
    return false;
  }
  if (part.tag && node.tag !== part.tag) {
    return false;
  }
  if (part.id && node.attrs.id !== part.id) {
    return false;
  }
  const classes = String(node.attrs.class ?? '').split(/\s+/).filter(Boolean);
  if (part.classes.some((name) => !classes.includes(name))) {
    return false;
  }
  return part.attrs.every(({ name, value }) => Object.hasOwn(node.attrs, name) && (value === null || node.attrs[name] === value));
}

// Does `node` match the selector (parts read right to left, each ancestor tried for the parts before)?
export function matches(node, { parts }) {
  if (!matchesCompound(node, parts[parts.length - 1])) {
    return false;
  }
  let index = parts.length - 2;
  for (let parent = node.parent; index >= 0 && parent && parent.tag !== '#root'; parent = parent.parent) {
    if (matchesCompound(parent, parts[index])) {
      index -= 1;
    }
  }
  return index < 0;
}
