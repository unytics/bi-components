// <tab-group>: the <section>s it holds, one at a time, behind a row of tabs. The name of a tab is the first heading
// of its section (<section><h2>Sales</h2> ...</section>), which the tab shows instead: written for a page without
// the component (no script, a print, a model reading it), the same HTML reads as sections with their titles.
//
// Why a component, when rows and cards are CSS (layout.css): tabs need behaviour. The tabs are buttons with the
// roles of a tab list, the arrows move between them, a print shows every section with its heading.
//
// The sections that are not shown keep their width: they are hidden with no height (not display: none), so a chart
// in them is drawn at its size, and is ready when its tab opens. Every section queries at once, as the rest of the
// page: a print, a copy for a Host, an export and an evaluation see every tab, and the engine gets one batch.
// The open tab is the viewer's, as the sort of a table: it is not part of the selection (filters, period, options),
// which goes to the engine and would ask every component again.
//
// Its look is in its own shadow DOM: the tab list (::part(tablist), ::part(tab)) and how a section is hidden.

import { msg, languageOf, MESSAGES_EVENT } from '../i18n.js';
import { serialize, watchPrint, unwatchPrint } from '../print.js';

const HEADING = ':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6';

// The tab to open after a key, among `count` tabs, from `index`: null for a key that moves nothing.
// Arrows wrap around (left and up go back), Home and End go to the first and last tab.
export function tabAfterKey(key, index, count) {
  if (!count) {
    return null;
  }
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (index + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (index - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

const CSS = `
  /* Safari on iOS enlarges text in a shadow root even where the page turns that off: keep the sizes written here */
  :host, * { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
  :host { display: block; min-width: 0; font-family: var(--bic-font, inherit); }
  /* The line under the tabs is a shadow inside the strip, under the underline of the selected tab: no tab goes past
     the strip, so the strip scrolls sideways when the tabs are too wide, never up and down */
  [role="tablist"] {
    display: flex; overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; margin-bottom: var(--bic-gap, 1rem);
    box-shadow: inset 0 -1px 0 var(--bic-border, color-mix(in srgb, currentColor 20%, transparent));
  }
  [role="tablist"]:empty { display: none; }
  [role="tab"] {
    flex: none; min-height: 2.5em; padding: 0 1em; margin: 0; cursor: pointer; white-space: nowrap;
    font: inherit; font-family: inherit; color: var(--bic-muted, inherit); background: none;
    border: 0; border-bottom: 2px solid transparent; border-radius: 0;
  }
  [role="tab"]:hover { color: var(--bic-fg, inherit); border-bottom-color: var(--bic-border, currentColor); }
  [role="tab"][aria-selected="true"] { color: var(--bic-fg, inherit); font-weight: 600; border-bottom-color: var(--bic-primary, currentColor); }
  [role="tab"]:focus-visible { outline: 2px solid var(--bic-primary, Highlight); outline-offset: -2px; }
  [role="tab"]:active { background: color-mix(in srgb, currentColor 8%, transparent); }
  /* A section not shown: no height, nothing to see or to reach, but its width, so that its charts are drawn */
  ::slotted(section) { display: block; }
  ::slotted(section[hidden]) {
    height: 0 !important; min-height: 0 !important; overflow: hidden !important; visibility: hidden !important;
    margin-block: 0 !important; padding-block: 0 !important; border-block: 0 !important; pointer-events: none !important;
  }
  @media print {
    [role="tablist"] { display: none; }
    ::slotted(section[hidden]) { height: auto !important; overflow: visible !important; visibility: visible !important; }
    ::slotted(section) { break-before: auto; margin-bottom: 1em; }
  }
`;

// A class to extend where there is no DOM (Node imports tabAfterKey)
const Element = typeof HTMLElement === 'undefined' ? class {} : HTMLElement;

class TabGroup extends Element {

  connectedCallback() {
    if (!this.shadowRoot) {
      this.selected = 0;
      this.attachShadow({ mode: 'open' });
      this.shadowRoot.innerHTML = `<style>${CSS}</style><div role="tablist" part="tablist"></div><slot></slot>`;
      this.tablist = this.shadowRoot.querySelector('[role="tablist"]');
      this.tablist.addEventListener('click', (event) => {
        const tab = event.target.closest('[role="tab"]');
        if (tab) {
          this.select(Number(tab.dataset.index));
        }
      });
      this.tablist.addEventListener('keydown', (event) => {
        const next = tabAfterKey(event.key, this.selected, this.sections.length);
        if (next !== null) {
          event.preventDefault();
          this.select(next, { focus: true });
        }
      });
    }
    // Sections added later (a page still loading, a framework, a script) get their tab
    this.observer ||= new MutationObserver(() => this.update());
    this.observer.observe(this, { childList: true });
    this.on_messages ||= () => this.update();
    document.addEventListener(MESSAGES_EVENT, this.on_messages);
    watchPrint(this);
    this.update();
  }

  disconnectedCallback() {
    this.observer?.disconnect();
    document.removeEventListener(MESSAGES_EVENT, this.on_messages);
    unwatchPrint(this);
  }

  get sections() {
    return Array.from(this.children).filter((child) => child.localName === 'section');
  }

  // The index of the open tab; set it to open another
  get selectedIndex() {
    return this.selected;
  }

  set selectedIndex(index) {
    this.select(Number(index));
  }

  label_of(section, index) {
    const heading = section.querySelector(HEADING);
    const text = (heading?.textContent || '').replace(/\s+/g, ' ').trim();
    return text || msg('tabs.tab', { n: index + 1 }, languageOf(this));
  }

  // The tabs, from the sections as they are now
  update() {
    const sections = this.sections;
    this.selected = Math.max(0, Math.min(this.selected, sections.length - 1));
    const labels = sections.map((section, index) => this.label_of(section, index));
    const tabs = Array.from(this.tablist.children);
    if (tabs.length !== labels.length || tabs.some((tab, index) => tab.textContent !== labels[index])) {
      this.tablist.replaceChildren(...labels.map((label, index) => {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.setAttribute('role', 'tab');
        tab.setAttribute('part', 'tab');
        tab.dataset.index = index;
        tab.textContent = label;
        return tab;
      }));
    }
    sections.forEach((section, index) => {
      section.setAttribute('role', 'tabpanel');
      section.ariaLabel = labels[index];
      // The heading is the name of the tab: shown again for a print
      const heading = section.querySelector(HEADING);
      if (heading && !('bicTabLabel' in heading.dataset)) {
        heading.dataset.bicTabLabel = '';
        heading.style.display = 'none';
      }
    });
    this.show();
  }

  select(index, { focus = false } = {}) {
    const count = this.sections.length;
    if (!count || !Number.isInteger(index)) {
      return;
    }
    this.selected = Math.max(0, Math.min(index, count - 1));
    this.show();
    if (focus) {
      this.tablist.children[this.selected]?.focus();
    }
  }

  show() {
    this.sections.forEach((section, index) => {
      section.hidden = index !== this.selected;
    });
    Array.from(this.tablist.children).forEach((tab, index) => {
      tab.setAttribute('aria-selected', String(index === this.selected));
      tab.tabIndex = index === this.selected ? 0 : -1;  // one stop in the tab order; the arrows move between tabs
    });
  }

  // ---- Print (src/print.js): every section, each with its heading ----

  headings() {
    return this.sections.map((section) => section.querySelector(':scope > [data-bic-tab-label]')).filter(Boolean);
  }

  before_print() {
    this.headings().forEach((heading) => { heading.style.display = ''; });
  }

  after_print() {
    this.headings().forEach((heading) => { heading.style.display = 'none'; });
  }

  // The copy for a Host that prints: the sections one under the other, with their headings, without the tabs
  print_html() {
    const sections = this.sections;
    const hidden = sections.map((section) => section.hidden);
    this.before_print();
    sections.forEach((section) => { section.hidden = false; });
    try {
      return `<div class="bic-tab-group">${Array.from(this.childNodes).map(serialize).join('')}</div>`;
    }
    finally {
      sections.forEach((section, index) => { section.hidden = hidden[index]; });
      this.after_print();
    }
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('tab-group')) {
  customElements.define('tab-group', TabGroup);
}
