// The copy of a sandboxed dashboard that its Host prints, cleaned by the Host. Pure module: no DOM.
//
// The copy comes from the frame (PRINT_RES): it is untrusted HTML. `sanitizeSnapshot` reads it and writes
// another HTML text, made only of the elements and attributes of an allowlist: text, layout, tables, lists,
// SVG drawings, images in `data:` addresses, styles. Whatever the input, the output holds no script, no event
// attribute, no <meta>, <base>, <link>, <form>, frame or <foreignObject>, and no address but a `data:` image or
// a `#id` inside an SVG drawing.
//
// How it stays safe without parsing HTML as a browser does: every text it writes is escaped (`&`, `<`, `>`,
// and `"` in attributes), and the only element whose text is not escaped is <style>, which never gets a `<`.
// So the browser that reads the output sees exactly the elements written here, whatever this reader
// understood of the input. The Content Security Policy of the print document (`buildPrintDocument` of
// host-bridge.js) is the second wall: no script but the Host's, no network.

// HTML elements written as they are
const HTML = new Set([
  'div', 'span', 'p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'section', 'article', 'header', 'footer', 'main', 'aside', 'nav', 'figure', 'figcaption', 'blockquote', 'pre',
  'code', 'kbd', 'samp', 'var', 'strong', 'b', 'em', 'i', 'u', 's', 'small', 'sub', 'sup', 'mark', 'abbr', 'time',
  'q', 'cite', 'dfn', 'del', 'ins', 'wbr', 'address', 'details', 'summary',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'table', 'caption', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'img', 'style',
]);
// HTML elements dropped with everything inside them: what runs, loads, navigates, asks for input, or is
// another document
const HTML_DROPPED = new Set([
  'script', 'noscript', 'template', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'param',
  'meta', 'link', 'base', 'title', 'head',
  'button', 'input', 'select', 'textarea', 'option', 'optgroup', 'datalist', 'output', 'progress', 'meter',
  'canvas', 'video', 'audio', 'source', 'track', 'picture', 'map', 'area', 'portal', 'dialog', 'slot',
  'math', 'xmp', 'noembed', 'noframes', 'plaintext', 'listing', 'marquee',
]);
// Any other HTML element (a link, a form, a custom element) is unwrapped: its content is kept, not its tag
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr', 'keygen', 'frame']);
// Read up to their closing tag, as a browser does
const RAW_TEXT = new Set(['script', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'textarea', 'title']);

// SVG elements written as they are, by their lower-case name (a parser of HTML gives them in lower case)
const SVG = new Map([
  'svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'title',
  'desc', 'defs', 'clipPath', 'linearGradient', 'radialGradient', 'stop', 'mask', 'marker', 'symbol',
].map((name) => [name.toLowerCase(), name]));
// Any other SVG element is dropped with its content: <foreignObject> (HTML inside a drawing), <use>, <image>,
// <a>, <script>, <style>, the animations (they can change any attribute), the filters (<feImage> loads)

const GLOBAL_ATTRIBUTES = new Set(['class', 'id', 'style', 'title', 'lang', 'dir', 'role', 'hidden']);
const HTML_ATTRIBUTES = new Set([
  'colspan', 'rowspan', 'scope', 'headers', 'span', 'width', 'height', 'align', 'valign', 'start', 'reversed',
  'type', 'value', 'datetime', 'alt', 'abbr', 'border', 'cellpadding', 'cellspacing', 'open', 'src',
]);
const SVG_ATTRIBUTES = new Map([
  'd', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'fx', 'fy', 'dx', 'dy', 'width', 'height',
  'viewBox', 'preserveAspectRatio', 'points', 'transform', 'opacity', 'visibility', 'display',
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray',
  'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'paint-order', 'vector-effect',
  'shape-rendering', 'text-rendering', 'clip-path', 'clip-rule', 'clipPathUnits', 'mask', 'maskUnits',
  'maskContentUnits', 'marker-start', 'marker-mid', 'marker-end', 'markerWidth', 'markerHeight', 'refX', 'refY',
  'orient', 'markerUnits', 'offset', 'stop-color', 'stop-opacity', 'gradientUnits', 'gradientTransform',
  'spreadMethod', 'text-anchor', 'dominant-baseline', 'alignment-baseline', 'baseline-shift', 'font-family',
  'font-size', 'font-weight', 'font-style', 'letter-spacing', 'word-spacing', 'text-decoration', 'textLength',
  'lengthAdjust', 'rotate', 'xml:space', 'version', 'baseProfile',
].map((name) => [name.toLowerCase(), name]));

// An image is kept only as the bytes of a raster image, in its own attribute: no address to load
const DATA_IMAGE = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]*$/i;
// Inside a drawing, a value may point to an element of the drawing (clip-path="url(#zr0-c0)"), nothing else
const LOCAL_URL = /^url\(\s*(['"]?)#[\w.:-]+\1\s*\)$/i;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

// The entities a serializer writes; any other is left as it is written (and written back as text)
function decode(text) {
  return text.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|amp|lt|gt|quot|apos|nbsp);?/gi, (match, name) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '�';
    }
    return ENTITIES[name.toLowerCase()] ?? match;
  });
}

const escapeText = (text) => text.replace(/[&<>]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char]);
const escapeAttribute = (text) => text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);

// CSS of the copy: never a `<` (so never a closing tag), and no address to load but `data:` and `#id`.
// (A CSS escape can still spell `url(`: the policy of the print document lets nothing load.)
export function cleanCss(css) {
  return String(css)
    .replace(/</g, '\\3c ')
    .replace(/@import\b/gi, '@blocked-import')
    .replace(/(^|[^\w-])((?:-webkit-)?image-set|cross-fade|element)\(/gi, '$1blocked-$2(')
    .replace(/(^|[^\w-])url\(\s*(?!['"]?\s*(?:data:|#))/gi, '$1blocked-url(');
}

// An email (options.email): its links (https only, no credentials) and its images by cid: of its own parts
const HTTPS_LINK = /^https:\/\/[^\s/@]+(?:[/?#][^\s]*)?$/i;

// One attribute, cleaned, or null when it is not kept
function cleanAttribute(element, svg, rawName, rawValue, email = null) {
  const lower = rawName.toLowerCase();
  const value = decode(rawValue);
  let name;
  if (email && !svg && element === 'img' && lower === 'src') {
    return value.startsWith('cid:') && email.cids.has(value.slice(4)) ? ['src', value] : null;
  }
  if (email && !svg && element === 'a' && lower === 'href') {
    return HTTPS_LINK.test(value.trim()) ? ['href', value.trim()] : null;
  }
  if (GLOBAL_ATTRIBUTES.has(lower) || /^aria-[a-z-]+$/.test(lower)) {
    name = lower;
  }
  else if (svg) {
    name = SVG_ATTRIBUTES.get(lower);
  }
  else if (HTML_ATTRIBUTES.has(lower)) {
    name = lower;
    // `src` of an image only, as a data: image; `type` and `value` of a list only (those of a form are gone)
    if ((lower === 'src' && (element !== 'img' || !DATA_IMAGE.test(value)))
      || ((lower === 'type' || lower === 'value') && !['ol', 'li'].includes(element))) {
      return null;
    }
  }
  if (!name) {
    return null;
  }
  if (name === 'style') {
    // (a style written by a component holds no backslash: one is only there to hide a word from this check)
    return value.includes('\\') ? null : [name, cleanCss(value)];
  }
  if (svg && /url\(/i.test(value) && !LOCAL_URL.test(value.trim())) {
    return null;
  }
  return [name, value];
}

// Reads a start tag at `index` (just after "<name"): its attributes, where it ends, whether it is "/>"
function readAttributes(html, index) {
  const attributes = [];
  let at = index;
  for (;;) {
    while (at < html.length && /[\s/]/.test(html[at])) {
      if (html[at] === '/' && html[at + 1] === '>') {
        return { attributes, end: at + 2, selfClosing: true };
      }
      at += 1;
    }
    if (at >= html.length) {
      return { attributes, end: at, selfClosing: false };
    }
    if (html[at] === '>') {
      return { attributes, end: at + 1, selfClosing: false };
    }
    const name = html.slice(at).match(/^[^\s/>][^\s/>=]*/)[0];
    at += name.length;
    while (at < html.length && /\s/.test(html[at])) {
      at += 1;
    }
    let value = '';
    if (html[at] === '=') {
      at += 1;
      while (at < html.length && /\s/.test(html[at])) {
        at += 1;
      }
      const quote = html[at];
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, at + 1);
        const stop = close < 0 ? html.length : close;
        value = html.slice(at + 1, stop);
        at = stop + 1;
      }
      else {
        value = html.slice(at).match(/^[^\s>]*/)[0];
        at += value.length;
      }
    }
    attributes.push([name, value]);
  }
}

// Untrusted HTML -> HTML made only of the allowlist (see the top of this file).
// { email: { cids } }: the HTML of an email (src/outputs/email.js), sent by a frame for the Host to build its .eml:
// links (<a href="https://...">) are kept, and images by cid: when the id is one of `cids`, its own parts.
export function sanitizeSnapshot(input, { email = null } = {}) {
  const html = String(input ?? '');
  const mail = email ? { cids: new Set(email.cids || []) } : null;
  const out = [];
  // Open elements: { name, written, svg, dropped }
  const stack = [];
  let dropped = 0;  // open elements dropped with their content
  const inSvg = () => stack.length > 0 && stack[stack.length - 1].svg;
  const write = (text) => {
    if (!dropped) {
      out.push(text);
    }
  };
  let index = 0;
  while (index < html.length) {
    const open = html.indexOf('<', index);
    const stop = open < 0 ? html.length : open;
    if (stop > index) {
      write(escapeText(decode(html.slice(index, stop))));
      index = stop;
      continue;
    }
    // A comment, a doctype, a processing instruction, CDATA: left out
    if (html.startsWith('<!--', index)) {
      const close = html.indexOf('-->', index + 4);
      index = close < 0 ? html.length : close + 3;
      continue;
    }
    if (html[index + 1] === '!' || html[index + 1] === '?') {
      const close = html.indexOf('>', index);
      index = close < 0 ? html.length : close + 1;
      continue;
    }
    // An end tag: closes the nearest open element of that name, and those opened inside it
    const end = html.slice(index).match(/^<\/([A-Za-z][^\s/>]*)[^>]*>?/);
    if (end) {
      index += end[0].length;
      const name = end[1].toLowerCase();
      const at = stack.map((element) => element.name).lastIndexOf(name);
      if (at >= 0) {
        while (stack.length > at) {
          const element = stack.pop();
          if (element.dropped) {
            dropped -= 1;
          }
          else if (element.written) {
            write(`</${element.written}>`);
          }
        }
      }
      continue;
    }
    const start = html.slice(index).match(/^<([A-Za-z][^\s/>]*)/);
    if (!start) {
      write('&lt;');
      index += 1;
      continue;
    }
    const name = start[1].toLowerCase();
    const { attributes, end: after, selfClosing } = readAttributes(html, index + start[0].length);
    index = after;
    const svg = inSvg() || name === 'svg';
    // Elements whose text runs to their closing tag: kept only for <style>, in HTML
    if (RAW_TEXT.has(name) && !(svg && name === 'title')) {
      const close = html.slice(index).search(new RegExp(`</${name}[\\s/>]`, 'i'));
      const text = close < 0 ? html.slice(index) : html.slice(index, index + close);
      index = close < 0 ? html.length : index + close;
      const closing = html.slice(index).match(/^<\/[^>]*>?/);
      index += closing ? closing[0].length : 0;
      if (name === 'style' && !svg) {
        write(`<style>${cleanCss(text)}</style>`);
      }
      continue;
    }
    const element = { name, svg };
    if (svg) {
      element.written = SVG.get(name);
      element.dropped = !element.written;
    }
    else if (HTML_DROPPED.has(name)) {
      element.dropped = true;
    }
    else if (HTML.has(name) || (mail && name === 'a')) {
      element.written = name;
    }
    // (any other HTML element: neither written nor dropped, its content is kept)
    const kept = element.written ? attributes.map(([key, value]) => cleanAttribute(name, svg, key, value, mail)).filter(Boolean) : [];
    if (name === 'img' && !kept.some(([key]) => key === 'src')) {
      element.written = undefined;  // an image without a data: image is nothing
    }
    if (element.written) {
      // (an attribute given twice: the first one counts, as in a browser)
      const seen = new Set();
      const text = kept.filter(([key]) => !seen.has(key) && seen.add(key)).map(([key, value]) => ` ${key}="${escapeAttribute(value)}"`).join('');
      write(`<${element.written}${text}>`);
    }
    const empty = svg ? selfClosing : VOID.has(name);
    if (empty) {
      if (element.written && svg) {
        write(`</${element.written}>`);
      }
      continue;
    }
    if (element.dropped) {
      dropped += 1;
    }
    stack.push(element);
  }
  while (stack.length) {
    const element = stack.pop();
    if (element.dropped) {
      dropped -= 1;
    }
    else if (element.written) {
      write(`</${element.written}>`);
    }
  }
  return out.join('');
}
