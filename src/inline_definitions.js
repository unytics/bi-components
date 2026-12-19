// The components a dashboard defines in its own <script> (BIComponents.define, or define given to a function pushed to
// window.BIComponentsReady), read as text, never run: the validator checks their tags and attributes, the outputs
// draw a table of their data. A model may write one in an artifact when no component of the library fits
// (docs/reference/define.md).
//
//   inlineDefinitions(scriptsOf(html), { attributes })
//   -> { definitions: [{ tag, offset, manifest, levels, multi, problems }], unread: [offset] }
//
// What is read is what is written as values: strings, numbers, booleans, arrays and objects of them, and the
// attributes the library shares (attributes.SHAPE_CHART, ...BIComponents.attributes.QUERY, given as `attributes`).
// A definition whose tag cannot be read is in `unread`; one whose attributes cannot be read has manifest.attributes
// null: its tag is known, its attributes are not checked. Pure module; python/src/bi_components/_inline.py is the
// same, line for line (tests/fixtures/validate_dashboard.json).
import { after, isComment, skipExpression, skipLiteral } from './js_text.js';

// A value written otherwise than as a value (a function, a computation, a variable): not read
export const UNREAD = Object.freeze({ unread: true });
const IDENTIFIER = /[A-Za-z_$][\w$]*/y;
const NUMBER = /-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const LEVELS = ['option', 'figure', 'html', 'compose', 'element'];
const KINDS = ['chart', 'value', 'table', 'explore', 'filter'];
const TAG = /^[a-z][a-z0-9]*(-[a-z0-9]+)+$/;
// define of the library, as a page writes it: define(...), BIComponents.define(...), window.BIComponents.define(...)
const OWNERS = /(^|[^\w$.])((window|globalThis|self)\s*\.\s*)?BIComponents\s*\.\s*$/;
// A reference to the attributes the library shares: attributes.X, BIComponents.attributes.X, window.BIComponents...
const SHARED = /^(?:(?:window|globalThis|self)\.)?(?:BIComponents\.)?attributes\.([A-Za-z_$][\w$]*)$/;

// The scripts of a page that hold code: [{ text, offset }], `offset` that of the text in the page. Not a script with
// src (a file), nor one of data (type="application/json") or of a template
export function scriptsOf(html) {
  const text = String(html ?? '');
  const scripts = [];
  const pattern = /<!--[\s\S]*?(?:-->|$)|<script\b([^>]*)>([\s\S]*?)(?:<\/script\s*>|$)/gi;
  let match;
  while ((match = pattern.exec(text))) {
    if (match[0].startsWith('<!--') || !isCode(match[1])) {
      continue;
    }
    scripts.push({ text: match[2], offset: match.index + match[0].indexOf('>') + 1 });
  }
  return scripts;
}

// Whether the attributes of a <script> say it runs code: no src, a type of JavaScript or none
function isCode(attributes) {
  if (/(^|\s)src\s*=/i.test(attributes)) {
    return false;
  }
  const type = attributes.match(/(?:^|\s)type\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  const value = (type?.[1] ?? type?.[2] ?? type?.[3] ?? '').trim().toLowerCase();
  return value === '' || value === 'module' || /^(text|application)\/(javascript|ecmascript)$/.test(value);
}

const skipSpace = (text, i) => {
  let j = i;
  for (;;) {
    while (j < text.length && /\s/.test(text[j])) {
      j += 1;
    }
    if (isComment(text, j)) {
      j = skipLiteral(text, j, '');
      continue;
    }
    return j;
  }
};

// A string or a template without ${...}, as its value
function stringValue(raw) {
  const quote = raw[0];
  const body = raw.slice(1, -1);
  if (quote === '`' && body.includes('${')) {
    return UNREAD;
  }
  return body.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|\r\n|[\s\S])/g, (_, escape) => {
    if (escape[0] === 'u' || escape[0] === 'x') {
      return String.fromCodePoint(parseInt(escape.replace(/[ux{}]/g, ''), 16));
    }
    return { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0', '\n': '', '\r\n': '' }[escape] ?? escape;
  });
}

// The value written at i -> { value, end }: a literal, an array, an object ({ __spreads: [refs] } when it spreads
// others), a reference ({ __ref: 'attributes.title' }), or UNREAD (the end is then that of the expression)
export function readValue(text, start) {
  const i = skipSpace(text, start);
  const char = text[i];
  if (char === "'" || char === '"' || char === '`') {
    const end = skipLiteral(text, i, '');
    return { value: stringValue(text.slice(i, end)), end };
  }
  if (char === '[') {
    const items = [];
    let j = skipSpace(text, i + 1);
    let read = true;
    while (j < text.length && text[j] !== ']') {
      if (text.startsWith('...', j)) {
        read = false;
      }
      const item = text.startsWith('...', j) ? { value: UNREAD, end: skipExpression(text, j + 3, ',]') } : readValue(text, j);
      items.push(item.value);
      j = skipSpace(text, item.end);
      if (text[j] === ',') {
        j = skipSpace(text, j + 1);
      }
      else if (text[j] !== ']') {
        return { value: UNREAD, end: skipExpression(text, i, ',}])') };
      }
    }
    return { value: read ? items : UNREAD, end: j + 1 };
  }
  if (char === '{') {
    return readObject(text, i);
  }
  NUMBER.lastIndex = i;
  const number = NUMBER.exec(text);
  if (number && /[\s,}\]);]/.test(text[NUMBER.lastIndex] ?? ' ')) {
    return { value: Number(number[0]), end: NUMBER.lastIndex };
  }
  // A reference, a.b.c, followed by the end of the value
  const reference = text.slice(i).match(/^[A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*/);
  if (reference) {
    const end = skipSpace(text, i + reference[0].length);
    if (end >= text.length || ',}])'.includes(text[end])) {
      const name = reference[0].replace(/\s+/g, '');
      const words = { true: true, false: false, null: null, undefined };
      return { value: Object.hasOwn(words, name) ? words[name] : { __ref: name }, end: i + reference[0].length };
    }
  }
  return { value: UNREAD, end: skipExpression(text, i, ',}])') };
}

// An object written at i: its keys and values, the references it spreads in __spreads, and in __unread the keys
// whose value is not one (a method, a computed key: __opaque)
function readObject(text, i) {
  const object = {};
  const spreads = [];
  let opaque = false;
  let j = skipSpace(text, i + 1);
  while (j < text.length && text[j] !== '}') {
    if (text.startsWith('...', j)) {
      const value = readValue(text, j + 3);
      spreads.push(value.value?.__ref ?? null);
      j = skipSpace(text, value.end);
    }
    else {
      let key = null;
      if (text[j] === "'" || text[j] === '"') {
        const end = skipLiteral(text, j, '');
        key = stringValue(text.slice(j, end));
        j = end;
      }
      else {
        IDENTIFIER.lastIndex = j;
        const word = IDENTIFIER.exec(text);
        if (word) {
          key = word[0];
          j = IDENTIFIER.lastIndex;
          // get x() {...}, async x() {...}
          const next = skipSpace(text, j);
          if (['get', 'set', 'async', 'static'].includes(key) && /[A-Za-z_$[]/.test(text[next] ?? '')) {
            IDENTIFIER.lastIndex = next;
            key = IDENTIFIER.exec(text)?.[0] ?? null;
            j = key === null ? next : IDENTIFIER.lastIndex;
          }
        }
        else {
          NUMBER.lastIndex = j;
          const number = NUMBER.exec(text);
          if (number) {
            key = number[0];
            j = NUMBER.lastIndex;
          }
        }
      }
      j = skipSpace(text, j);
      if (key === null) {
        // [computed]: value, or anything else
        opaque = true;
        j = skipSpace(text, skipExpression(text, j, ',}'));
      }
      else if (text[j] === ':') {
        const value = readValue(text, j + 1);
        object[key] = value.value;
        j = skipSpace(text, value.end);
      }
      else if (text[j] === '(') {
        // A method: its parameters and its body
        object[key] = UNREAD;
        j = skipSpace(text, skipExpression(text, j, ',}'));
      }
      else {
        // { title }: a variable
        object[key] = { __ref: key };
      }
    }
    if (text[j] === ',') {
      j = skipSpace(text, j + 1);
    }
    else if (text[j] !== '}') {
      return { value: UNREAD, end: skipExpression(text, i, ',}])') };
    }
  }
  if (spreads.length) {
    Object.defineProperty(object, '__spreads', { value: spreads });
  }
  if (opaque) {
    Object.defineProperty(object, '__opaque', { value: true });
  }
  return { value: object, end: j + 1 };
}

// The value of a reference to the attributes of the library, or UNREAD
const shared = (reference, attributes) => {
  const name = typeof reference === 'string' ? reference.match(SHARED)?.[1] : null;
  return name && attributes && Object.hasOwn(attributes, name) ? attributes[name] : UNREAD;
};

// A value with its references to the shared attributes replaced, or UNREAD when one is anything else
function resolve(value, attributes) {
  if (value === UNREAD || value === undefined) {
    return UNREAD;
  }
  if (value !== null && typeof value === 'object' && '__ref' in value) {
    return shared(value.__ref, attributes);
  }
  if (Array.isArray(value)) {
    const items = value.map((item) => resolve(item, attributes));
    return items.includes(UNREAD) ? UNREAD : items;
  }
  if (value !== null && typeof value === 'object') {
    if (value.__opaque) {
      return UNREAD;
    }
    const out = {};
    for (const reference of value.__spreads || []) {
      const spread = shared(reference, attributes);
      if (spread === UNREAD || typeof spread !== 'object' || Array.isArray(spread)) {
        return UNREAD;
      }
      Object.assign(out, spread);
    }
    for (const [key, item] of Object.entries(value)) {
      const resolved = resolve(item, attributes);
      if (resolved === UNREAD) {
        return UNREAD;
      }
      out[key] = resolved;
    }
    return out;
  }
  return value;
}

// The attributes of a manifest, as the validator reads them: { name: { type, ... } }, or null when one is not read
function attributesOf(value, attributes) {
  const resolved = resolve(value, attributes);
  if (resolved === UNREAD || resolved === null || typeof resolved !== 'object' || Array.isArray(resolved)) {
    return null;
  }
  return Object.values(resolved).every((attribute) => attribute && typeof attribute === 'object' && !Array.isArray(attribute) && typeof attribute.type === 'string') ? resolved : null;
}

// The definition written at i of a script (the first argument of define): an object, or a variable declared before
const definitionAt = (text, i) => {
  const at = skipSpace(text, i);
  if (text[at] === '{') {
    return readValue(text, at).value;
  }
  const name = text.slice(at).match(/^[A-Za-z_$][\w$]*(?=\s*\))/)?.[0];
  if (!name) {
    return UNREAD;
  }
  const declared = new RegExp(`(?:const|let|var)\\s+${name.replace(/\$/g, '\\$')}\\s*=\\s*\\{`, 'g');
  const before = text.slice(0, at);
  let last = null;
  let found;
  while ((found = declared.exec(before))) {
    last = found;
  }
  return last ? readValue(text, last.index + last[0].length - 1).value : UNREAD;
};

// What define would refuse in a definition read: the messages of src/registry.js, in short
function problemsOf(definition, tag, reserved, taken) {
  const problems = [];
  const refuse = (message) => problems.push(`BIComponents.define refuses <${tag}>: ${message}`);
  if (!TAG.test(tag)) {
    problems.push(`BIComponents.define refuses the tag "${tag}": it is not the name of a custom element, lower case words joined by "-", such as acme-gauge.`);
    return problems;
  }
  const prefix = tag.split('-')[0];
  if (taken.has(tag)) {
    refuse('it is a tag of the library. Name yours with a prefix of your own, such as acme-.');
    return problems;
  }
  if (reserved.has(prefix)) {
    refuse(`it starts with "${prefix}-", a prefix of the library, which may add a tag of that name: start it with a prefix of your own, such as acme-${tag.split('-').slice(1).join('-')}.`);
  }
  const manifest = definition.manifest;
  if (manifest !== undefined && manifest !== UNREAD && (manifest === null || typeof manifest !== 'object' || '__ref' in manifest)) {
    return problems;
  }
  if (manifest === undefined) {
    refuse('it needs manifest: { kind, summary, example, attributes }.');
  }
  else if (manifest !== UNREAD && !manifest.__spreads && !manifest.__opaque) {
    if (typeof manifest.kind === 'string' && !KINDS.includes(manifest.kind)) {
      refuse(`manifest.kind is one of ${KINDS.join(', ')}, not "${manifest.kind}".`);
    }
    const lacks = ['kind', 'summary', 'example', 'attributes'].filter((key) => !(key in manifest));
    if (lacks.length) {
      refuse(`manifest needs ${lacks.join(', ')}.`);
    }
  }
  if (!definition.__spreads && !definition.__opaque) {
    const levels = LEVELS.filter((level) => level in definition);
    if (levels.length !== 1) {
      refuse(`it draws with one of option (ECharts), figure (a key figure), html (HTML of its own), compose (other tags) or element (a class): it has ${levels.length ? levels.join(' and ') : 'none'}.`);
    }
  }
  return problems;
}

// The definitions of the scripts: `attributes` the shared attributes of the library (src/attributes.js, or
// `attributes` of the manifest of dist/), `tags` the tags of the library (none may be defined again)
export function inlineDefinitions(scripts, { attributes = {}, tags = [] } = {}) {
  const reserved = new Set(['bi', 'source', 'output', ...tags.map((tag) => tag.split('-')[0])]);
  const taken = new Set(tags);
  const definitions = [];
  const unread = [];
  for (const { text, offset } of scripts) {
    let previous = '';
    let i = 0;
    while (i < text.length) {
      const end = skipLiteral(text, i, previous);
      if (end !== -1) {
        if (!isComment(text, i)) {
          previous = 'x';
        }
        i = end;
        continue;
      }
      const char = text[i];
      if (text.startsWith('define', i) && !/[\w$]/.test(text[i - 1] ?? '') && !/[\w$]/.test(text[i + 6] ?? '')) {
        const open = skipSpace(text, i + 6);
        // customElements.define(...) and function define(...) are not that of the library
        const before = text.slice(Math.max(0, i - 80), i);
        const accepted = /\.\s*$/.test(before) ? OWNERS.test(before) : !/\bfunction\s*$/.test(before);
        if (text[open] === '(' && accepted) {
          const definition = definitionAt(text, open + 1);
          const tag = definition !== UNREAD && definition && typeof definition === 'object' && typeof definition.tag === 'string' ? definition.tag : null;
          if (tag === null) {
            unread.push(offset + i);
          }
          else {
            const manifest = definition.manifest && typeof definition.manifest === 'object' && !('__ref' in definition.manifest) && definition.manifest !== UNREAD ? definition.manifest : null;
            const read = (key) => (manifest && key in manifest ? resolve(manifest[key], attributes) : UNREAD);
            const requires = read('requires');
            const query = definition.query && typeof definition.query === 'object' && definition.query !== UNREAD ? definition.query : null;
            definitions.push({
              tag,
              offset: offset + i,
              manifest: {
                kind: typeof read('kind') === 'string' ? read('kind') : null,
                summary: typeof read('summary') === 'string' ? read('summary') : '',
                example: typeof read('example') === 'string' ? read('example') : '',
                requires: Array.isArray(requires) && requires.every((group) => Array.isArray(group) && group.every((name) => typeof name === 'string')) ? requires : null,
                attributes: manifest ? attributesOf(manifest.attributes, attributes) : null,
              },
              level: LEVELS.find((level) => level in definition) ?? null,
              multi: typeof query?.multi === 'boolean' ? query.multi : null,
              problems: problemsOf(definition, tag, reserved, taken),
            });
          }
          i = open;
          previous = 'x';
          continue;
        }
      }
      if (/[A-Za-z_$]/.test(char)) {
        IDENTIFIER.lastIndex = i;
        i = IDENTIFIER.exec(text) ? IDENTIFIER.lastIndex : i + 1;
        previous = 'x';
        continue;
      }
      if (!/\s/.test(char)) {
        previous = after(char);
      }
      i += 1;
    }
  }
  return { definitions, unread };
}
