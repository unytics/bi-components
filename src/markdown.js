// The Markdown of <bi-markdown>: a small subset, read by our own reader. Pure module (no DOM, no network): the
// component (src/components/markdown.js), the outputs (src/outputs/content.js) and the validator read the same tree.
// python/src/bi_components/_markdown.py is the same reader, line for line: tests/fixtures/markdown.json holds cases
// both languages check.
//
//   readMarkdown('## What happened\n\nRevenue reached **￼**.')
//   -> { blocks: [{ type: 'heading', level: 2, line: 0, inlines: [...] }, { type: 'paragraph', line: 2, inlines: [
//        { type: 'text', text: 'Revenue reached ' }, { type: 'strong', children: [{ type: 'value', index: 0 }] },
//        { type: 'text', text: '.' }] }], length: 42, truncated: false, notes: [] }
//
// The source is the text of the block, each <bi-value> written as one U+FFFC (VALUE). What it reads:
// - blocks: headings (# to ######, then a space), paragraphs, bulleted (-, *, +) and numbered (1. or 1)) lists on two
//   levels, block quotes (>) holding paragraphs and lists. A block: { type, line, ... }, `line` counted from 0 in the
//   source as given.
// - inline: **bold**, __bold__, *italic*, _italic_ (at a word boundary), [text](address), a backslash before ASCII
//   punctuation, a hard break (a backslash or two spaces at the end of a line), values.
// Anything else is text, as written. Every loop goes once over the text: no regular expression that may backtrack
// runs on what the author wrote.

export const VALUE = '￼';
// The most characters of a block, after its common indentation is taken off
export const MAX_CHARS = 20000;
// The longest address of a link
export const MAX_LINK = 2048;
// Bold and italic nest one inside the other, no deeper
const MAX_DEPTH = 2;

const SPACE = /\s/;
const WORD = /[\p{L}\p{N}]/u;
const PUNCTUATION = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~';

// undefined: the start or the end of the text, read as a space
const isSpace = (char) => char === undefined || SPACE.test(char);
const isWord = (char) => char !== undefined && (char === VALUE || WORD.test(char));
const isBlank = (line) => countSpaces(line) === line.length;

function countSpaces(line) {
  let count = 0;
  while (count < line.length && line[count] === ' ') {
    count += 1;
  }
  return count;
}

// Spaces at the end of a line taken off (only spaces: a no-break space is text)
function trimEndSpaces(line) {
  let end = line.length;
  while (end > 0 && line[end - 1] === ' ') {
    end -= 1;
  }
  return line.slice(0, end);
}

// Each tab to the next multiple of 4 columns, counted in characters (code points)
function expandTabs(line) {
  if (!line.includes('\t')) {
    return line;
  }
  let out = '';
  let column = 0;
  for (const char of line) {
    if (char === '\t') {
      const width = 4 - (column % 4);
      out += ' '.repeat(width);
      column += width;
    }
    else {
      out += char;
      column += 1;
    }
  }
  return out;
}

const codePoints = (text) => Array.from(text).length;
const countValues = (text) => text.split(VALUE).length - 1;

// The lines of a source: line ends made \n, tabs expanded, the first line (on the line of the tag) without its
// leading spaces, the common indentation of the other lines taken off, blank lines at the start and at the end
// dropped. { lines, start }: `start` is the line of the source of lines[0].
export function sourceLines(source) {
  const raw = String(source ?? '').replace(/\r\n?/g, '\n').split('\n').map(expandTabs);
  const rest = raw.slice(1);
  let indent = Infinity;
  for (const line of rest) {
    if (!isBlank(line)) {
      indent = Math.min(indent, countSpaces(line));
    }
  }
  const lines = [raw[0].slice(countSpaces(raw[0])), ...rest.map((line) => (isBlank(line) ? '' : line.slice(indent)))];
  let start = 0;
  while (start < lines.length && isBlank(lines[start])) {
    start += 1;
  }
  let end = lines.length;
  while (end > start && isBlank(lines[end - 1])) {
    end -= 1;
  }
  return { lines: lines.slice(start, end), start };
}

// A heading: 1 to 6 #, then a space or the end of the line; the closing #s dropped. null for anything else.
function headingOf(content) {
  let level = 0;
  while (level < content.length && content[level] === '#') {
    level += 1;
  }
  if (level === 0 || level > 6 || (level < content.length && content[level] !== ' ')) {
    return null;
  }
  let text = trimEndSpaces(content.slice(level + countSpaces(content.slice(level))));
  let hashes = 0;
  while (hashes < text.length && text[text.length - 1 - hashes] === '#') {
    hashes += 1;
  }
  if (hashes === text.length) {
    text = '';
  }
  else if (hashes && text[text.length - 1 - hashes] === ' ') {
    text = trimEndSpaces(text.slice(0, text.length - hashes));
  }
  return { level, text };
}

// A list item: its indentation, its marker (-, *, + or 1. 1)), at least one space, the text.
// { indent, ordered, number, content, text } or null. `content`: the column of its text.
function itemOf(line) {
  const indent = countSpaces(line);
  let position = indent;
  let ordered = false;
  let number = null;
  if ('-*+'.includes(line[position] ?? '\0')) {
    position += 1;
  }
  else {
    let digits = 0;
    while (digits < 9 && /[0-9]/.test(line[position + digits] ?? '')) {
      digits += 1;
    }
    if (!digits || !'.)'.includes(line[position + digits] ?? '\0')) {
      return null;
    }
    ordered = true;
    number = Number(line.slice(position, position + digits));
    position += digits + 1;
  }
  const spaces = countSpaces(line.slice(position));
  if (!spaces) {
    return null;
  }
  return { indent, ordered, number, content: position + (spaces > 4 ? 1 : spaces), text: line.slice(position + spaces) };
}

// A line that starts a block other than a paragraph, and so ends one. A numbered list interrupts a paragraph only
// from 1: "2025. A good year" in a sentence stays text.
function startsBlock(line, quoted) {
  const content = line.slice(countSpaces(line));
  if (!quoted && (headingOf(content) || content.startsWith('>'))) {
    return true;
  }
  const item = itemOf(line);
  return Boolean(item && (!item.ordered || item.number === 1));
}

// The lines of a paragraph as one text: a line break is a space, a hard break (a backslash, or two spaces, at the
// end of a line) is \n
function joinLines(lines) {
  let text = '';
  lines.forEach((written, index) => {
    let line = written.slice(countSpaces(written));
    if (index === lines.length - 1) {
      text += trimEndSpaces(line);
      return;
    }
    let backslashes = 0;
    while (backslashes < line.length && line[line.length - 1 - backslashes] === '\\') {
      backslashes += 1;
    }
    if (backslashes % 2 === 1) {
      text += `${line.slice(0, -1)}\n`;
    }
    else if (line.endsWith('  ')) {
      text += `${trimEndSpaces(line)}\n`;
    }
    else {
      text += `${trimEndSpaces(line)} `;
    }
  });
  return text;
}

// A line of a table, as GitHub writes them: | a | b |
const isTableLine = (line) => {
  const content = trimEndSpaces(line.slice(countSpaces(line)));
  return content.length > 1 && content.startsWith('|') && content.endsWith('|');
};

// The tree of a source: { blocks, length, truncated, notes }. `length`: its characters once the common indentation
// is taken off; past MAX_CHARS the rest is not read (`truncated`). `notes`: what the subset does not read
// ([{ code: 'markdown-table' | 'markdown-image', line }]), for the validator.
export function readMarkdown(source) {
  let { lines, start } = sourceLines(source);
  const whole = lines.join('\n');
  const length = codePoints(whole);
  const truncated = length > MAX_CHARS;
  if (truncated) {
    lines = Array.from(whole).slice(0, MAX_CHARS).join('').split('\n');
  }
  // The rank of the first value of each line: a value keeps its rank, whatever block reads it
  const bases = [];
  let count = 0;
  for (const line of lines) {
    bases.push(count);
    count += countValues(line);
  }
  const notes = [];
  const ctx = { notes, start };
  const blocks = readBlocks(lines, bases, 0, false, ctx);
  return { blocks, length, truncated, notes };
}

// The values of some lines, in their order: the rank of each
function valuesOf(lines, bases, indexes) {
  const values = [];
  for (const index of indexes) {
    for (let k = 0; k < countValues(lines[index]); k += 1) {
      values.push(bases[index] + k);
    }
  }
  return values;
}

function readBlocks(lines, bases, offset, quoted, ctx) {
  const blocks = [];
  const lineOf = (index) => ctx.start + offset + index;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) {
      i += 1;
      continue;
    }
    const content = line.slice(countSpaces(line));
    const heading = quoted ? null : headingOf(content);
    if (heading) {
      blocks.push({ type: 'heading', level: heading.level, line: lineOf(i), inlines: readInline(heading.text, valuesOf(lines, bases, [i]), lineOf(i), ctx) });
      i += 1;
      continue;
    }
    if (!quoted && content.startsWith('>')) {
      const inner = [];
      const first = i;
      while (i < lines.length && lines[i].slice(countSpaces(lines[i])).startsWith('>')) {
        const after = lines[i].slice(countSpaces(lines[i]) + 1);
        inner.push(after.startsWith(' ') ? after.slice(1) : after);
        i += 1;
      }
      blocks.push({ type: 'quote', line: lineOf(first), blocks: readBlocks(inner, bases.slice(first, i), offset + first, true, ctx) });
      continue;
    }
    if (itemOf(line)) {
      const { block, next } = readList(lines, bases, i, offset, ctx);
      blocks.push(block);
      i = next;
      continue;
    }
    const first = i;
    const indexes = [i];
    i += 1;
    while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines[i], quoted)) {
      indexes.push(i);
      i += 1;
    }
    if (indexes.some((index) => isTableLine(lines[index]))) {
      ctx.notes.push({ code: 'markdown-table', line: lineOf(first) });
    }
    blocks.push({ type: 'paragraph', line: lineOf(first), inlines: readInline(joinLines(indexes.map((index) => lines[index])), valuesOf(lines, bases, indexes), lineOf(first), ctx) });
  }
  return blocks;
}

// A list from its first item: { block, next }. A marker indented 2 spaces or more past the one of an item starts
// its sub-list; deeper ones are read on that second level. A line indented as far as the text of an item continues
// it. A blank line ends the list unless an item or a continuation follows; so does any other line.
function readList(lines, bases, from, offset, ctx) {
  const first = itemOf(lines[from]);
  const items = [];
  let current = null;
  let sub = null;
  let subItem = null;
  let i = from;
  const belongs = (index) => {
    const item = itemOf(lines[index]);
    const indent = countSpaces(lines[index]);
    if (item) {
      return item.indent >= current.indent + 2 || item.ordered === first.ordered;
    }
    return indent >= (subItem && indent >= subItem.content ? subItem.content : current.content);
  };
  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) {
      let next = i + 1;
      while (next < lines.length && isBlank(lines[next])) {
        next += 1;
      }
      if (next >= lines.length || !belongs(next)) {
        break;
      }
      i = next;
      continue;
    }
    const item = itemOf(line);
    if (item && current && item.indent >= current.indent + 2) {
      if (!sub) {
        sub = { type: 'list', ordered: item.ordered, start: item.ordered ? item.number : null, items: [] };
        current.sub = sub;
      }
      subItem = { indexes: [i], texts: [item.text], content: item.content, indent: item.indent };
      sub.items.push(subItem);
      i += 1;
      continue;
    }
    if (item) {
      if (item.ordered !== first.ordered) {
        break;
      }
      current = { indexes: [i], texts: [item.text], content: item.content, indent: item.indent, sub: null };
      items.push(current);
      sub = null;
      subItem = null;
      i += 1;
      continue;
    }
    const indent = countSpaces(line);
    const target = subItem && indent >= subItem.content ? subItem : indent >= current.content ? current : null;
    if (!target) {
      break;
    }
    target.indexes.push(i);
    target.texts.push(line);
    i += 1;
  }
  const line = ctx.start + offset + from;
  const read = (item) => readInline(joinLines(item.texts), valuesOf(lines, bases, item.indexes), line, ctx);
  const block = {
    type: 'list',
    ordered: first.ordered,
    start: first.ordered ? first.number : null,
    line,
    items: items.map((item) => ({
      inlines: read(item),
      list: item.sub ? { type: 'list', ordered: item.sub.ordered, start: item.sub.start, items: item.sub.items.map((one) => ({ inlines: read(one), list: null })) } : null,
    })),
  };
  return { block, next: i };
}


// ---- Inline ----

// The inline tree of a text: [{ type: 'text', text } | { type: 'value', index } | { type: 'break' } |
// { type: 'strong' | 'em', children } | { type: 'link', href, children }]. `values`: the rank of each VALUE of the
// text, in order. Emphasis follows the delimiter runs of CommonMark, simplified: a run opens before a non-space
// and closes after one; `_` only at a word boundary. A link is [text](address), the address without spaces.
export function readInline(text, values = [], line = 0, ctx = { notes: [] }) {
  const chars = Array.from(text);
  const n = chars.length;
  let valueIndex = 0;
  // From each position, the first ")" or space: where the address of a link ends
  const stop = new Int32Array(n + 1);
  stop[n] = n;
  for (let k = n - 1; k >= 0; k -= 1) {
    stop[k] = chars[k] === ')' || chars[k] === VALUE || isSpace(chars[k]) ? k : stop[k + 1];
  }

  // The nodes, as a linked list: emphasis and links take the nodes between their delimiters as children
  let head = null;
  let tail = null;
  const append = (node) => {
    node.prev = tail;
    node.next = null;
    if (tail) {
      tail.next = node;
    }
    else {
      head = node;
    }
    tail = node;
    return node;
  };
  const remove = (node) => {
    if (node.prev) {
      node.prev.next = node.next;
    }
    else {
      head = node.next;
    }
    if (node.next) {
      node.next.prev = node.prev;
    }
    else {
      tail = node.prev;
    }
  };
  let buffer = '';
  const flush = () => {
    if (buffer) {
      append({ type: 'text', text: buffer });
      buffer = '';
    }
  };

  // The delimiter runs of * and _ not matched yet, as a linked list
  let lastDelimiter = null;
  const dropDelimiter = (delimiter) => {
    if (delimiter.previousDelimiter) {
      delimiter.previousDelimiter.nextDelimiter = delimiter.nextDelimiter;
    }
    if (delimiter.nextDelimiter) {
      delimiter.nextDelimiter.previousDelimiter = delimiter.previousDelimiter;
    }
    else {
      lastDelimiter = delimiter.previousDelimiter;
    }
  };

  // The emphasis of the delimiters above `bottom`, matched from the first closer (CommonMark's process emphasis)
  const emphasis = (bottom) => {
    let closer = lastDelimiter;
    if (!closer || closer === bottom) {
      return;
    }
    while (closer.previousDelimiter && closer.previousDelimiter !== bottom) {
      closer = closer.previousDelimiter;
    }
    const openersBottom = { '*': bottom, _: bottom };
    while (closer) {
      if (!closer.canClose) {
        closer = closer.nextDelimiter;
        continue;
      }
      let opener = closer.previousDelimiter;
      let found = false;
      while (opener && opener !== bottom && opener !== openersBottom[closer.char]) {
        if (opener.char === closer.char && opener.canOpen) {
          found = true;
          break;
        }
        opener = opener.previousDelimiter;
      }
      if (found) {
        const inner = [];
        let depth = 0;
        for (let node = opener.next; node !== closer; node = node.next) {
          inner.push(node);
          depth = Math.max(depth, node.depth || 0);
        }
        if (depth < MAX_DEPTH) {
          // ***text***: italic inside bold
          const use = opener.count >= 3 && closer.count >= 3 ? 1 : opener.count >= 2 && closer.count >= 2 ? 2 : 1;
          opener.count -= use;
          closer.count -= use;
          for (let between = closer.previousDelimiter; between && between !== opener; between = between.previousDelimiter) {
            dropDelimiter(between);
          }
          const node = { type: use === 2 ? 'strong' : 'em', children: inner, depth: depth + 1 };
          opener.next = node;
          node.prev = opener;
          node.next = closer;
          closer.prev = node;
          if (opener.count === 0) {
            dropDelimiter(opener);
            remove(opener);
          }
          if (closer.count === 0) {
            const next = closer.nextDelimiter;
            dropDelimiter(closer);
            remove(closer);
            closer = next;
          }
          continue;
        }
      }
      // No opener for this closer: later closers of its character look no lower
      openersBottom[closer.char] = closer.previousDelimiter;
      const next = closer.nextDelimiter;
      if (!closer.canOpen) {
        dropDelimiter(closer);
      }
      closer = next;
    }
    // What is left is text
    while (lastDelimiter && lastDelimiter !== bottom) {
      dropDelimiter(lastDelimiter);
    }
  };

  // The [ and ![ that may open a link or an image
  const brackets = [];
  let serial = 0;
  let activeFrom = 0;  // a link holds no link: the [ before a link are text

  let i = 0;
  while (i < n) {
    const char = chars[i];
    if (char === '\\' && i + 1 < n && PUNCTUATION.includes(chars[i + 1])) {
      buffer += chars[i + 1];
      i += 2;
    }
    else if (char === '\n') {
      flush();
      append({ type: 'break' });
      i += 1;
    }
    else if (char === VALUE) {
      flush();
      append({ type: 'value', index: values[valueIndex] ?? valueIndex });
      valueIndex += 1;
      i += 1;
    }
    else if (char === '*' || char === '_') {
      let end = i;
      while (end < n && chars[end] === char) {
        end += 1;
      }
      const before = chars[i - 1];
      const after = chars[end];
      let canOpen = !isSpace(after);
      let canClose = !isSpace(before);
      if (char === '_') {
        canOpen = canOpen && !isWord(before);
        canClose = canClose && !isWord(after);
      }
      flush();
      const delimiter = append({ type: 'delimiter', char, count: end - i, canOpen, canClose, previousDelimiter: lastDelimiter, nextDelimiter: null });
      if (lastDelimiter) {
        lastDelimiter.nextDelimiter = delimiter;
      }
      lastDelimiter = delimiter;
      i = end;
    }
    else if (char === '[' || (char === '!' && chars[i + 1] === '[')) {
      flush();
      const image = char === '!';
      brackets.push({ node: append({ type: 'text', text: image ? '![' : '[' }), image, bottom: lastDelimiter, serial: serial++ });
      i += image ? 2 : 1;
    }
    else if (char === ']' && brackets.length) {
      const opener = brackets.pop();
      const from = i + 2;
      const end = from <= n ? stop[from] : n;
      const active = opener.image || opener.serial >= activeFrom;
      flush();
      const empty = opener.node === tail;
      if (!active || chars[i + 1] !== '(' || end >= n || chars[end] !== ')' || end === from || (empty && !opener.image)) {
        buffer += ']';
        i += 1;
        continue;
      }
      const href = chars.slice(from, end).join('');
      emphasis(opener.bottom);
      if (opener.image) {
        // The text of an image, never the image: no request
        ctx.notes.push({ code: 'markdown-image', line });
        remove(opener.node);
      }
      else {
        const children = [];
        let depth = 0;
        for (let node = opener.node.next; node; node = node.next) {
          children.push(node);
          depth = Math.max(depth, node.depth || 0);
        }
        opener.node.next = null;
        tail = opener.node;
        remove(opener.node);
        append({ type: 'link', href, children, depth });
        activeFrom = serial;
      }
      i = end + 1;
    }
    else {
      buffer += char;
      i += 1;
    }
  }
  flush();
  emphasis(null);
  const nodes = [];
  for (let node = head; node; node = node.next) {
    nodes.push(node);
  }
  return plain(nodes);
}

// The nodes as plain objects: delimiters left are text, texts side by side are one
function plain(nodes) {
  const out = [];
  for (const node of nodes) {
    const text = node.type === 'delimiter' ? node.char.repeat(node.count) : node.type === 'text' ? node.text : null;
    if (text !== null) {
      if (!text) {
        continue;
      }
      if (out.length && out[out.length - 1].type === 'text') {
        out[out.length - 1].text += text;
      }
      else {
        out.push({ type: 'text', text });
      }
    }
    else if (node.type === 'value') {
      out.push({ type: 'value', index: node.index });
    }
    else if (node.type === 'break') {
      out.push({ type: 'break' });
    }
    else if (node.type === 'link') {
      out.push({ type: 'link', href: node.href, children: plain(node.children) });
    }
    else {
      out.push({ type: node.type, children: plain(node.children) });
    }
  }
  return out;
}


// ---- Links ----

// An address a link of <bi-markdown> may go to: http, https or mailto, no credentials, no control character or
// space, MAX_LINK characters at most. Read by hand, the same in every language (no URL parser that differs).
export function isSafeMarkdownLink(href) {
  const text = String(href ?? '');
  if (!text || codePoints(text) > MAX_LINK || /[\u0000- \u007f-\u009f\s\\]/.test(text) || text.includes(VALUE)) {
    return false;
  }
  const lower = text.toLowerCase();
  if (lower.startsWith('mailto:')) {
    const address = text.slice(7).split('?')[0];
    const at = address.indexOf('@');
    return at > 0 && at === address.lastIndexOf('@') && at < address.length - 1;
  }
  const scheme = lower.startsWith('https://') ? 8 : lower.startsWith('http://') ? 7 : 0;
  if (!scheme) {
    return false;
  }
  const rest = text.slice(scheme);
  let end = 0;
  while (end < rest.length && !'/?#'.includes(rest[end])) {
    end += 1;
  }
  const authority = rest.slice(0, end);
  return /^[A-Za-z0-9.-]+(:[0-9]{1,5})?$/.test(authority) && /[A-Za-z0-9]/.test(authority.split(':')[0]);
}


// ---- Reading a tree ----

// Every inline node of a list of blocks, in order (lists and quotes opened), with the block it is in
export function* inlinesOf(blocks) {
  for (const block of blocks) {
    if (block.type === 'quote') {
      yield* inlinesOf(block.blocks);
    }
    else if (block.type === 'list') {
      for (const item of block.items) {
        yield* walk(item.inlines, block);
        if (item.list) {
          yield* inlinesOf([{ ...item.list, line: block.line }]);
        }
      }
    }
    else {
      yield* walk(block.inlines, block);
    }
  }
}

function* walk(inlines, block) {
  for (const node of inlines) {
    yield { node, block };
    if (node.children) {
      yield* walk(node.children, block);
    }
  }
}

// The text of inline nodes, each value given by `valueText(index)`
export function inlineText(inlines, valueText = () => '') {
  return inlines.map((node) => (node.type === 'text' ? node.text : node.type === 'value' ? valueText(node.index) : node.type === 'break' ? '\n' : node.children ? inlineText(node.children, valueText) : '')).join('');
}
