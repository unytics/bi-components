// JavaScript read as text, never run: where a string, a template, a comment or a regular expression ends, and where an
// expression ends. The validator reads the definitions written in a <script> of a dashboard with it
// (src/inline_definitions.js), the build leaves the texts of the declarations out of the page with it
// (bin/strip_texts.mjs). Pure module; python/src/bi_components/_inline.py is the same, line for line.

// After one of these (or at the start), a '/' starts a regular expression, not a division
const BEFORE_REGEX = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^']);

export const isComment = (source, i) => source[i] === '/' && (source[i + 1] === '/' || source[i + 1] === '*');

// The end (exclusive) of the string, template, comment or regular expression that starts at i, or -1 when none does.
// `previous`: the last character before i that is not a space ('x' for a name or a value)
export function skipLiteral(source, i, previous) {
  const char = source[i];
  if (char === '/' && source[i + 1] === '/') {
    const end = source.indexOf('\n', i);
    return end === -1 ? source.length : end;
  }
  if (char === '/' && source[i + 1] === '*') {
    const end = source.indexOf('*/', i + 2);
    return end === -1 ? source.length : end + 2;
  }
  if (char === "'" || char === '"') {
    let j = i + 1;
    while (j < source.length && source[j] !== char && source[j] !== '\n') {
      j += source[j] === '\\' ? 2 : 1;
    }
    return Math.min(j + 1, source.length);
  }
  if (char === '`') {
    let j = i + 1;
    while (j < source.length && source[j] !== '`') {
      if (source[j] === '\\') {
        j += 2;
      }
      else if (source[j] === '$' && source[j + 1] === '{') {
        j = skipExpression(source, j + 2, '}') + 1;
      }
      else {
        j += 1;
      }
    }
    return Math.min(j + 1, source.length);
  }
  if (char === '/' && BEFORE_REGEX.has(previous)) {
    let j = i + 1;
    let inClass = false;
    while (j < source.length && source[j] !== '\n' && (inClass || source[j] !== '/')) {
      if (source[j] === '\\') {
        j += 1;
      }
      else if (source[j] === '[') {
        inClass = true;
      }
      else if (source[j] === ']') {
        inClass = false;
      }
      j += 1;
    }
    j += 1;
    while (j < source.length && /[a-z]/.test(source[j])) {
      j += 1;
    }
    return Math.min(j, source.length);
  }
  return -1;
}

// What `previous` becomes after the character at i
export const after = (char) => (/[\w$]/.test(char) ? 'x' : char);

// The index of the first character of `stops` at depth 0 from i, or the end of the text: a value ends at ',', '}',
// ']' or ')', an expression of a template at its '}'
export function skipExpression(source, i, stops) {
  let depth = 0;
  let previous = '';
  let j = i;
  while (j < source.length) {
    const char = source[j];
    if (depth === 0 && stops.includes(char)) {
      return j;
    }
    const end = skipLiteral(source, j, previous);
    if (end !== -1) {
      if (!isComment(source, j)) {
        previous = 'x';
      }
      j = end;
      continue;
    }
    if ('([{'.includes(char)) {
      depth += 1;
    }
    else if (')]}'.includes(char)) {
      if (depth === 0) {
        return j;
      }
      depth -= 1;
    }
    if (!/\s/.test(char)) {
      previous = after(char);
    }
    j += 1;
  }
  return j;
}
