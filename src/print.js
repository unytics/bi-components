// Print: what the components do before the browser lays out the sheets, and after.
//
// - In a page (Ctrl+P, "Save as PDF"): on `beforeprint`, each component that registered itself gets
//   `before_print()` (a chart draws itself again as a vector drawing, a table draws every row it loaded), then
//   `after_print()`. `beforeprint` handlers run before the layout of the sheets: what they draw is printed.
// - In a sandboxed frame, which cannot print: `snapshotHtml()` gives the Host a static copy of the page, with
//   each component replaced by its `print_html()` (iframe-bridge.js, PRINT_REQ). The Host checks it and prints it.
//
// The module does nothing when it is imported outside a browser (tests).

const components = new Set();
let printing = false;
let printMedia;

// Called by a component when it enters the page, and when it leaves it
export function watchPrint(component) {
  components.add(component);
}

export function unwatchPrint(component) {
  components.delete(component);
}

// One call per print, whoever announces it: `beforeprint`, or the media query (Safari, a print from a test)
export function beforePrint() {
  if (printing) {
    return;
  }
  printing = true;
  for (const component of components) {
    try {
      component.before_print?.();
    }
    catch (error) {
      console.error(error);
    }
  }
}

export function afterPrint() {
  if (!printing) {
    return;
  }
  printing = false;
  for (const component of components) {
    try {
      component.after_print?.();
    }
    catch (error) {
      console.error(error);
    }
  }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('beforeprint', beforePrint);
  window.addEventListener('afterprint', afterPrint);
  // (kept in a variable: a list of media nobody holds may be collected, with its listener)
  printMedia = window.matchMedia?.('print');
  printMedia?.addEventListener?.('change', (event) => (event.matches ? beforePrint() : afterPrint()));
}


// ---- The copy of a page, for a Host that prints it ----

const text = (value) => String(value).replace(/[&<>]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char]);
const quoted = (value) => String(value).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);
// Elements whose content is never printed
const SKIPPED = new Set(['script', 'noscript', 'template', 'iframe', 'object', 'embed', 'link', 'meta', 'base', 'title']);
const VOID = new Set(['area', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

export function serialize(node) {
  if (node.nodeType === 3) {
    return text(node.data);
  }
  if (node.nodeType !== 1) {
    return '';
  }
  // A component gives its own copy
  if (typeof node.print_html === 'function') {
    try {
      return node.print_html();
    }
    catch (error) {
      console.error(error);
      return '';
    }
  }
  const name = node.localName;
  if (SKIPPED.has(name)) {
    return '';
  }
  // A drawing of a script (a custom chart): its image
  if (name === 'canvas') {
    try {
      return `<img src="${quoted(node.toDataURL('image/png'))}" style="max-width: 100%" alt="">`;
    }
    catch {
      return '';
    }
  }
  if (name === 'style') {
    return `<style>${node.textContent}</style>`;
  }
  const attributes = Array.from(node.attributes).map((attribute) => ` ${attribute.name}="${quoted(attribute.value)}"`).join('');
  if (VOID.has(name)) {
    return `<${name}${attributes}>`;
  }
  return `<${name}${attributes}>${Array.from(node.childNodes).map(serialize).join('')}</${name}>`;
}

// The styles of the page, then its body, each component as its `print_html()`: a static copy, which the Host
// checks before it prints it (`buildPrintDocument` of host-bridge.js).
export function snapshotHtml(doc = globalThis.document) {
  const styles = Array.from(doc.head.querySelectorAll('style')).map((style) => `<style>${style.textContent}</style>`).join('\n');
  return `${styles}\n${Array.from(doc.body.childNodes).map(serialize).join('')}`;
}

// Resolves when no component is loading any more, or after `timeoutMs`
export function whenSettled(doc = globalThis.document, timeoutMs = 5000) {
  const started = Date.now();
  return new Promise((resolve) => {
    const look = () => {
      if (!doc.querySelector('[data-state="loading"]') || Date.now() - started >= timeoutMs) {
        resolve();
      }
      else {
        setTimeout(look, 50);
      }
    };
    look();
  });
}

// The class and the style of a component, with `classes` added: its copy keeps its place in the layout of the
// page (a column of a grid, a width)
export function layoutAttributes(element, classes) {
  const style = element.attributes.style?.value;
  return ` class="${quoted(`${element.className || ''} ${classes}`.trim())}"${style ? ` style="${quoted(style)}"` : ''}`;
}
