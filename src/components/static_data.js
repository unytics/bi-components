// <static-data name="gaps">[{"country": "France", "gap": 1200}]</static-data>: rows of the page (src/static_data.js).
// It shows nothing; the components that read it draw again when its rows change (the dashboard script, or any script).

class StaticData extends HTMLElement {
  connectedCallback() {
    if (!this.shadowRoot) {
      // Its text stays in the page, for the scripts, and is not drawn
      this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host { display: none !important; }</style>';
    }
    this.watcher ||= new MutationObserver(() => this.changed());
    this.watcher.observe(this, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['name'] });
    this.changed();
  }

  disconnectedCallback() {
    this.watcher.disconnect();
  }

  changed() {
    const name = (this.getAttribute('name') || '').trim();
    for (const component of this.ownerDocument.querySelectorAll('[data-component]')) {
      if (name && component.dashboard && (component.getAttribute('table') || '').trim() === name) {
        component.render({ force: true });
      }
    }
  }
}

customElements.define('static-data', StaticData);
