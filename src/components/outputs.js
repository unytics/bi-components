// The output tags: <output-email>, <output-teams>, <output-slack>, <output-google-chat>, <output-xlsx>, <output-png>. In the
// dashboard they draw nothing and query nothing: they say what a render (bi-components render, the Python package)
// writes for each channel, from the same page (src/outputs/).
//
// A page with an output gets a row of tabs at its top (Dashboard · Email · Teams · ...): each tab shows
// what that output would send, rendered in the page. Its code (dist/bi-components-outputs.js) is loaded then, and
// only then: the components do not grow. <meta name="bi-components-outputs" content="off"> turns the tabs off
// (embedDashboard({ outputs: false }), as the gallery of Open Data Analytics does); content="preview", for a page that
// previews its outputs (the examples of the site, the playground): the messages come first, the first tab opens (src/outputs/ui.js).
import { loadLibrary } from './libraries.js';

const TAGS = ['output-email', 'output-teams', 'output-slack', 'output-google-chat', 'output-xlsx', 'output-png'];

let scheduled = false;
let mounted = null;
let mounting = false;

// `for="xlsx, #data"` on an element: it belongs to these outputs only, and the dashboard hides it unless the list says
// dashboard. The words as src/outputs/select.js reads them (a <label for> or an <output for> is HTML's own)
const HIDDEN = 'data-bic-output-only';
function hideOutputOnly() {
  if (!document.getElementById('bic-output-only')) {
    const style = document.createElement('style');
    style.id = 'bic-output-only';
    style.textContent = `[${HIDDEN}] { display: none !important; }`;
    document.head.append(style);
  }
  for (const element of document.querySelectorAll('[for]')) {
    if (element.localName === 'label' || element.localName === 'output') {
      continue;
    }
    const words = element.getAttribute('for').split(/[\s,]+/).map((word) => word.toLowerCase());
    element.toggleAttribute(HIDDEN, !words.includes('dashboard'));
  }
}

// off, preview, or ''
function outputsSetting() {
  return (document.querySelector('meta[name="bi-components-outputs"]')?.content || '').trim().toLowerCase();
}

// Once the page settled: one output or more, and the tabs come
function schedule() {
  if (scheduled) {
    return;
  }
  scheduled = true;
  setTimeout(async () => {
    scheduled = false;
    hideOutputOnly();
    const count = document.querySelectorAll(TAGS.join(', ')).length;
    const setting = outputsSetting();
    if (setting === 'always') {
      console.error('<meta name="bi-components-outputs" content="always"> is gone: remove it, one output is enough for the tabs.');
    }
    if (!count || setting === 'off') {
      mounted?.unmount?.();
      mounted = null;
      return;
    }
    if (mounted) {
      mounted.refresh?.();
      return;
    }
    if (mounting) {
      return;
    }
    mounting = true;
    try {
      const library = await loadLibrary('outputs');
      mounted = library.mountOutputs({ document, dashboard: () => window.dashboard, preview: setting === 'preview' });
    }
    catch (error) {
      console.error(`The tabs of the outputs could not start: ${error.message}`);
    }
    mounting = false;
  }, 0);
}

class OutputTag extends HTMLElement {
  static get observedAttributes() {
    return ['include', 'title', 'link', 'max-rows', 'lang', 'timezone', 'subject', 'preheader', 'attach', 'text', 'file-name', 'width'];
  }

  connectedCallback() {
    // Nothing to see in the dashboard
    this.hidden = true;
    this.setAttribute('aria-hidden', 'true');
    schedule();
  }

  disconnectedCallback() {
    schedule();
  }

  attributeChangedCallback() {
    if (this.isConnected) {
      schedule();
    }
  }

  // What the output says, read as written (src/outputs/ reads the HTML itself)
  get settings() {
    return Object.fromEntries(OutputTag.observedAttributes.filter((name) => this.hasAttribute(name)).map((name) => [name, this.getAttribute(name)]));
  }
}

// (one line each: tests/manifest.test.mjs reads the tags defined here)
if (typeof document !== 'undefined') {
  // A page whose `for` elements come after its output tags, or with no output tag
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', hideOutputOnly, { once: true });
  }
  else {
    hideOutputOnly();
  }
}

const define = (name, define_) => customElements.get(name) || define_();
define('output-email', () => customElements.define('output-email', class extends OutputTag {}));
define('output-teams', () => customElements.define('output-teams', class extends OutputTag {}));
define('output-slack', () => customElements.define('output-slack', class extends OutputTag {}));
define('output-google-chat', () => customElements.define('output-google-chat', class extends OutputTag {}));
define('output-xlsx', () => customElements.define('output-xlsx', class extends OutputTag {}));
define('output-png', () => customElements.define('output-png', class extends OutputTag {}));
