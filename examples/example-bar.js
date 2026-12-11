// The bar of the examples on the site: <example-bar> around the title and the intro of an example page.
// It adds the setup and the engine, then How it works (the <template id="how-it-works"> of the page, in a panel:
// a sheet on a phone), Code (the README of the example), GitHub and All examples. Not part of the library: a page
// copied without this file keeps its title and its intro.
//
//   <example-bar setup="Static" engine="DuckDB-WASM" readme="https://..." source="https://github.com/...">
//     <h1>Sales dashboard</h1>
//     <p>...</p>
//   </example-bar>
//   <template id="how-it-works"><h2>How it works</h2><img src="../../assets/diagrams/static.svg" alt="..."> ...</template>
//   <script src="../example-bar.js" defer></script>
const STYLE = `
example-bar { display: block; margin: 0 0 1.25rem; }
example-bar .exb-row { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem .5rem; margin: .5rem 0 0; font: 500 .85rem/1.4 Inter, system-ui, sans-serif; }
example-bar .exb-tag { padding: .1rem .55rem; border-radius: 99px; background: rgba(8, 145, 178, .12); color: #0e7490; font-size: .72rem; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; }
example-bar .exb-sep { flex: 1 1 auto; }
example-bar .exb-link, example-bar button.exb-link { display: inline-flex; align-items: center; min-height: 2rem; padding: .2rem .7rem; border: 1px solid rgba(127, 127, 127, .35); border-radius: .4rem; background: transparent; color: inherit; font: inherit; text-decoration: none; cursor: pointer; }
example-bar .exb-link:hover, example-bar .exb-link:focus-visible { border-color: #0e7490; color: #0e7490; outline: none; }
example-bar button.exb-how { border-color: #0e7490; background: #0e7490; color: #fff; }
example-bar button.exb-how:hover, example-bar button.exb-how:focus-visible { background: #155e75; color: #fff; }
dialog.exb-panel { width: min(30rem, calc(100vw - 2rem)); max-height: calc(100vh - 2rem); padding: 1.25rem 1.4rem; border: 1px solid rgba(127, 127, 127, .3); border-radius: .8rem; background: Canvas; color: CanvasText; font: 400 .95rem/1.55 Inter, system-ui, sans-serif; box-shadow: 0 1.2rem 3rem rgba(15, 23, 42, .25); }
dialog.exb-panel::backdrop { background: rgba(15, 23, 42, .45); }
dialog.exb-panel h2 { margin: 0 2rem .6rem 0; font-size: 1.15rem; }
dialog.exb-panel img { display: block; width: 100%; max-width: 22rem; height: auto; margin: .6rem auto; }
dialog.exb-panel p { margin: .5rem 0; }
dialog.exb-panel ol { margin: .3rem 0 .6rem; padding-left: 1.3rem; }
dialog.exb-panel .exb-close { position: absolute; top: .7rem; right: .7rem; width: 2.2rem; height: 2.2rem; border: 0; border-radius: 50%; background: transparent; color: inherit; font-size: 1.4rem; cursor: pointer; }
dialog.exb-panel .exb-more { display: flex; flex-wrap: wrap; gap: .5rem; margin-top: .8rem; }
@media (max-width: 40rem) {
  dialog.exb-panel { width: 100vw; max-width: 100vw; max-height: 85vh; margin: auto 0 0; border-radius: .9rem .9rem 0 0; }
}`;

class ExampleBar extends HTMLElement {
  connectedCallback() {
    if (this.querySelector('.exb-row')) return;
    if (!document.getElementById('exb-style')) {
      document.head.insertAdjacentHTML('beforeend', `<style id="exb-style">${STYLE}</style>`);
    }
    const row = document.createElement('div');
    row.className = 'exb-row';
    for (const name of ['setup', 'engine']) {
      if (this.getAttribute(name)) row.append(Object.assign(document.createElement('span'), { className: 'exb-tag', textContent: this.getAttribute(name) }));
    }
    row.append(Object.assign(document.createElement('span'), { className: 'exb-sep' }));
    const template = document.getElementById('how-it-works');
    if (template) {
      const button = Object.assign(document.createElement('button'), { type: 'button', className: 'exb-link exb-how', textContent: 'How it works' });
      button.addEventListener('click', () => this.open(template));
      row.append(button);
    }
    const links = [['Code', this.getAttribute('readme')], ['GitHub', this.getAttribute('source')], ['All examples', this.getAttribute('examples') || 'https://unytics.io/bi-components/examples/']];
    for (const [text, href] of links) {
      if (href) row.append(Object.assign(document.createElement('a'), { className: 'exb-link', href, textContent: text }));
    }
    const title = this.querySelector('h1');
    if (title) title.after(row); else this.prepend(row);
    if (new URLSearchParams(location.search).has('how-it-works') && template) this.open(template);
  }

  open(template) {
    let panel = document.querySelector('dialog.exb-panel');
    if (!panel) {
      panel = document.createElement('dialog');
      panel.className = 'exb-panel';
      panel.setAttribute('aria-label', 'How it works');
      panel.append(template.content.cloneNode(true));
      const more = document.createElement('div');
      more.className = 'exb-more';
      if (this.getAttribute('readme')) more.append(Object.assign(document.createElement('a'), { className: 'exb-link', href: this.getAttribute('readme'), textContent: 'How it is built' }));
      panel.append(more);
      const close = Object.assign(document.createElement('button'), { type: 'button', className: 'exb-close', textContent: '×' });
      close.setAttribute('aria-label', 'Close');
      close.addEventListener('click', () => panel.close());
      panel.prepend(close);
      panel.addEventListener('click', (event) => { if (event.target === panel) panel.close(); });   // a click on the backdrop
      // The links of the panel are styled by the bar
      more.querySelectorAll('a').forEach((a) => { a.style.cssText = 'display:inline-flex;padding:.3rem .8rem;border:1px solid #0e7490;border-radius:.4rem;color:#0e7490;text-decoration:none'; });
      document.body.append(panel);
    }
    panel.showModal();
  }
}

if (!customElements.get('example-bar')) customElements.define('example-bar', ExampleBar);
