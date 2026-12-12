// The output tags: <output-email>, <output-teams>, <output-slack>, <output-chat>, <output-xlsx>, <output-png>. In the
// dashboard they draw nothing and query nothing: they say what a render (bi-components render, the Python package)
// writes for each channel, from the same page (src/outputs/).
//
// A page with two outputs or more gets a row of tabs at its top (Dashboard · Email · Teams · ...): each tab shows
// what that output would send, rendered in the page. Its code (dist/bi-components-outputs.js) is loaded then, and
// only then: the components do not grow. <meta name="bi-components-outputs" content="off"> turns the tabs off
// (embedDashboard({ outputs: false }), as the gallery of Open Data Analytics does).
import { loadLibrary } from './libraries.js';

const TAGS = ['output-email', 'output-teams', 'output-slack', 'output-chat', 'output-xlsx', 'output-png'];

let scheduled = false;
let mounted = null;

function outputsOff() {
  return document.querySelector('meta[name="bi-components-outputs"]')?.content === 'off';
}

// Once the page settled: two outputs or more, and the tabs come
function schedule() {
  if (scheduled) {
    return;
  }
  scheduled = true;
  setTimeout(async () => {
    scheduled = false;
    const count = document.querySelectorAll(TAGS.join(', ')).length;
    if (count < 2 || outputsOff()) {
      mounted?.unmount?.();
      mounted = null;
      return;
    }
    if (mounted) {
      mounted.refresh?.();
      return;
    }
    try {
      const library = await loadLibrary('outputs');
      mounted = library.mountOutputs({ document, dashboard: () => window.dashboard });
    }
    catch (error) {
      console.error(`The tabs of the outputs could not start: ${error.message}`);
    }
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
const define = (name, define_) => customElements.get(name) || define_();
define('output-email', () => customElements.define('output-email', class extends OutputTag {}));
define('output-teams', () => customElements.define('output-teams', class extends OutputTag {}));
define('output-slack', () => customElements.define('output-slack', class extends OutputTag {}));
define('output-chat', () => customElements.define('output-chat', class extends OutputTag {}));
define('output-xlsx', () => customElements.define('output-xlsx', class extends OutputTag {}));
define('output-png', () => customElements.define('output-png', class extends OutputTag {}));
