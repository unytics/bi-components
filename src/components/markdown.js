// <bi-markdown>: commentary written in Markdown, with <bi-value> for every figure (src/markdown.js reads it).
//
// The light DOM is never changed: the text and the <bi-value> elements stay where the author (or a framework) put
// them, so that the outputs preview, the validator and React or Vue read the same source. What is drawn lives in a
// shadow root: headings, paragraphs, lists and quotes built with createElement and textContent only, never from
// HTML, and each <bi-value> slotted where it stands in the text (manual slot assignment; named slots where a browser
// lacks it). A link goes to http, https or mailto only (isSafeMarkdownLink); in a sandboxed frame, it opens through
// the Host, as the links of <data-table>, and is text when the Host takes no link.
import { MAX_CHARS, VALUE, isSafeMarkdownLink, readMarkdown } from '../markdown.js';
import { MESSAGES_EVENT, localeOf, msg } from '../i18n.js';
import { formatValue } from '../format.js';
import { layoutAttributes } from '../print.js';
import { followDashboard } from './base_chart.js';

// The typography of the text of a page (layout.css), here because the rules of the page do not cross a shadow root.
// Each element has a part named after its tag: bi-markdown::part(h2) { ... } restyles it.
const CSS = `
  :host { display: block; overflow-wrap: break-word; }
  :host([hidden]), :host([data-empty]) { display: none; }
  :host(:state(empty)) { display: none; }
  .bic-markdown > * { margin: 0; }
  .bic-markdown > * + * { margin-top: .75em; }
  .bic-markdown > :is(h1, h2, h3, h4, h5, h6) + * { margin-top: .4em; }
  h1 { font-size: 2rem; line-height: 1.15; font-weight: 650; letter-spacing: -.01em; text-wrap: balance; }
  h2 { font-size: 1.25rem; line-height: 1.3; font-weight: 600; text-wrap: balance; }
  h3, h4, h5, h6 { font-size: 1rem; line-height: 1.4; font-weight: 600; }
  p, li { max-width: 72ch; }
  ul, ol { margin: 0; padding-left: 1.25rem; }
  li + li, li > ul, li > ol { margin-top: .25rem; }
  a { color: var(--bic-primary, LinkText); text-underline-offset: .15em; }
  a:focus-visible { outline: 2px solid var(--bic-primary, Highlight); outline-offset: 2px; }
  blockquote { margin: 0; padding: 0 0 0 1em; border-left: 3px solid var(--bic-border, color-mix(in srgb, currentColor 25%, transparent)); color: var(--bic-muted, inherit); }
  blockquote > * { margin: 0; }
  blockquote > * + * { margin-top: .5em; }
  .bic-cut { color: var(--bic-error, #c62a1f); font-size: .8125rem; }
`;

// The source of a block: its text nodes, one VALUE per <bi-value> (a VALUE already in the text is removed), nothing
// for a comment, the text of any other element (not of <script>, <style> or <template>).
// { source, values: [the <bi-value> elements, in order] }
export function markdownSource(element) {
  const values = [];
  let source = '';
  for (const node of element.childNodes) {
    if (node.nodeType === 3) {
      source += node.data.split(VALUE).join('');
    }
    else if (node.nodeType === 1 && node.localName === 'bi-value') {
      source += VALUE;
      values.push(node);
    }
    else if (node.nodeType === 1 && !['script', 'style', 'template'].includes(node.localName)) {
      source += node.textContent.split(VALUE).join('');
    }
  }
  return { source, values };
}

const ELEMENTS = { strong: 'strong', em: 'em' };

class BiMarkdown extends HTMLElement {

  connectedCallback() {
    if (!this.shadowRoot) {
      // An empty block takes no row of the grid: a state of the element (an attribute where states are missing)
      try {
        this.internals = this.attachInternals();
        this.internals.states.add('bic-probe');
        this.internals.states.delete('bic-probe');
      }
      catch {
        this.internals = null;
      }
      const root = this.attachShadow({ mode: 'open', slotAssignment: 'manual' });
      this.manual = root.slotAssignment === 'manual' && typeof HTMLSlotElement !== 'undefined' && typeof HTMLSlotElement.prototype.assign === 'function';
      const style = document.createElement('style');
      style.textContent = CSS;
      this.container = document.createElement('div');
      this.container.className = 'bic-markdown';
      root.append(style, this.container);
      // A text changed by a script or a framework: drawn again, once per frame
      this.observer = new MutationObserver(() => this.schedule());
      // A click on a link of a sandboxed frame: the Host opens it, if it takes the address
      this.container.addEventListener('click', (event) => {
        const link = event.target.closest?.('a[data-host-link]');
        if (link && typeof window.dashboard?.open === 'function') {
          event.preventDefault();
          Promise.resolve(window.dashboard.open(link.href)).catch((error) => console.error(error));
        }
      });
      this.on_messages = () => this.render();
    }
    this.observer.observe(this, { childList: true, characterData: true, subtree: true });
    document.addEventListener(MESSAGES_EVENT, this.on_messages);
    // A dashboard installed later may take links (a Host that accepts them): drawn again
    this.stop_following?.();
    this.stop_following = followDashboard(() => this.render());
    this.render();
  }

  disconnectedCallback() {
    this.observer.disconnect();
    document.removeEventListener(MESSAGES_EVENT, this.on_messages);
    this.stop_following?.();
    cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  schedule() {
    if (this.frame) {
      return;
    }
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.render();
    });
    // (a hidden frame may draw no frame: a timer as well)
    setTimeout(() => {
      if (this.frame) {
        cancelAnimationFrame(this.frame);
        this.frame = null;
        this.render();
      }
    }, 100);
  }

  // How links are drawn: in a frame (a dashboard installed by a Host bridge), through the Host when it takes links,
  // else as text; in a page of your own, as links
  get link_mode() {
    const dashboard = window.dashboard;
    const framed = document.querySelector('meta[name="bi-components"]')?.content === 'embedded';
    if (!framed) {
      return 'page';
    }
    return typeof dashboard?.open === 'function' ? 'host' : 'text';
  }

  render() {
    const { source, values } = markdownSource(this);
    const tree = readMarkdown(source);
    const mode = this.link_mode;
    const empty = !tree.blocks.length;
    if (this.internals) {
      this.internals.states[empty ? 'add' : 'delete']('empty');
    }
    else if (('empty' in this.dataset) !== empty) {
      this.toggleAttribute('data-empty', empty);
    }
    const slots = [];
    const inline = (nodes, parent, inLink = false) => {
      for (const node of nodes) {
        if (node.type === 'text') {
          parent.append(document.createTextNode(node.text));
        }
        else if (node.type === 'break') {
          parent.append(document.createElement('br'));
        }
        else if (node.type === 'value') {
          const slot = document.createElement('slot');
          if (values[node.index]) {
            slots.push([slot, values[node.index]]);
          }
          parent.append(slot);
        }
        else if (node.type === 'link') {
          const safe = !inLink && isSafeMarkdownLink(node.href);
          const web = /^https?:/i.test(node.href);
          if (!safe || mode === 'text' || (mode === 'host' && !web)) {
            inline(node.children, parent, true);
            continue;
          }
          const link = document.createElement('a');
          link.setAttribute('part', 'a');
          link.href = node.href;
          if (web) {
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
          }
          if (mode === 'host') {
            link.dataset.hostLink = '';
          }
          inline(node.children, link, true);
          parent.append(link);
        }
        else {
          const element = document.createElement(ELEMENTS[node.type]);
          element.setAttribute('part', node.type);
          inline(node.children, element, inLink);
          parent.append(element);
        }
      }
    };
    const make = (tag, children) => {
      const element = document.createElement(tag);
      element.setAttribute('part', tag);
      if (children) {
        inline(children, element);
      }
      return element;
    };
    const list = (block) => {
      const element = make(block.ordered ? 'ol' : 'ul');
      if (block.ordered && block.start !== 1) {
        element.start = block.start;
      }
      for (const item of block.items) {
        const li = make('li', item.inlines);
        if (item.list) {
          li.append(list(item.list));
        }
        element.append(li);
      }
      return element;
    };
    const blocks = (items) => items.map((block) => {
      if (block.type === 'heading') {
        return make(`h${block.level}`, block.inlines);
      }
      if (block.type === 'list') {
        return list(block);
      }
      if (block.type === 'quote') {
        const quote = make('blockquote');
        quote.append(...blocks(block.blocks));
        return quote;
      }
      return make('p', block.inlines);
    });
    const drawn = blocks(tree.blocks);
    if (tree.truncated) {
      const cut = make('p');
      cut.className = 'bic-cut';
      cut.textContent = msg('markdown.cut', { length: formatValue(tree.length, 'int', { locale: localeOf(this) }), max: formatValue(MAX_CHARS, 'int', { locale: localeOf(this) }) }, this);
      drawn.push(cut);
      if (!this.reported_cut) {
        this.reported_cut = true;
        console.warn(`<bi-markdown>: ${tree.length} characters, ${MAX_CHARS} at most: the rest is not shown.`);
      }
    }
    this.container.replaceChildren(...drawn);
    // Each <bi-value> in its place: the same element, never created again (it does not query again)
    slots.forEach(([slot, value], index) => {
      if (this.manual) {
        slot.assign(value);
      }
      else {
        const name = `v${index + 1}`;
        slot.name = name;
        if (value.slot !== name) {
          value.slot = name;
        }
      }
    });
  }

  // The copy in a page a Host prints: the text as drawn, each value as its text. Texts are escaped; links keep their text.
  print_html() {
    const escape = (value) => String(value).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);
    const write = (node) => {
      if (node.nodeType === 3) {
        return escape(node.data);
      }
      if (node.localName === 'slot') {
        const value = this.manual ? node.assignedNodes()[0] : this.querySelector(`:scope > [slot="${node.name}"]`);
        return value?.print_html ? value.print_html() : escape(value?.textContent || '');
      }
      const tag = node.localName === 'a' ? 'span' : node.localName;
      const start = node.localName === 'ol' && node.start !== 1 ? ` start="${node.start}"` : '';
      return `<${tag}${start}>${Array.from(node.childNodes).map(write).join('')}</${tag}>`;
    };
    return `<div${layoutAttributes(this, 'bic-print bic-print-bi-markdown')}>${Array.from(this.container.childNodes).map(write).join('')}</div>`;
  }

}

customElements.define('bi-markdown', BiMarkdown);
