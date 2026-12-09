// The runtime of the conversation frame: one sandboxed frame for the whole thread. A classic script, given to
// embedDashboard in `resources`: it runs in the frame before bi-components.js.
//
// It does three things:
// 1. it adds to its document what the Host sends (the protocol below). It never writes the state itself and never
//    sends its document back: what is saved is the text the Host keeps;
// 2. it answers the components of the thread from the state of the document (the instant engine): each
//    <script type="application/json" data-bi-state="q_..."> holds every row of one result. No query leaves the
//    frame, so the Host refuses any QUERY_REQ from it;
// 3. it draws the <bi-artifact-card> elements, whose click asks the Host to open an artifact.
//
//   Host -> frame: conversation { html }      the whole document, when the frame is (re)loaded
//                  message { id, pending }    the agent thinks: an empty <bi-message pending>, a loader
//                  message { id, role, delta } a piece of text while the agent writes
//                  message { id, role, html, done: true }   the final message, checked by the Host
//                  state { id, entry }        one state entry, sent before the message that cites it
//                  artifact-opened { ref, version }   the panel shows this artifact: its cards are highlighted
//   frame -> Host: ready                      the frame can take the document
//                  open-artifact { ref, version }    a request, which the Host checks
(() => {
  const post = (message) => parent.postMessage(message, '*');
  // answered: components answered from the state; pending: loaders shown; streamed: pieces of text per message
  const stats = { answered: 0, pending: 0, streamed: {} };
  window.conversationFrame = stats;  // read by the end-to-end test

  const thread = () => document.querySelector('bi-conversation');
  const timeOf = (iso) => (iso ? `${iso.slice(11, 16)} UTC, ${iso.slice(0, 10)}` : 'unknown time');

  // ---- the instant engine: a table-mode query on q_... answered from the state of the document ----
  function readEntry(id) {
    const element = [...document.querySelectorAll('script[type="application/json"][data-bi-state]')].find((script) => script.dataset.biState === id);
    if (!element) {
      throw new Error(`No state entry ${id} in this conversation`);
    }
    return JSON.parse(element.textContent);
  }

  async function instantQuery(spec) {
    if (typeof spec !== 'object' || !/^q_[0-9a-f]{8}$/.test(spec.table || '')) {
      throw new Error('In the thread, a component reads a result: table="q_..."');
    }
    const answer = window.answerFromRows(spec.table, readEntry(spec.table), spec);
    stats.answered += 1;
    return answer;
  }

  // window.dashboard is made by bi-components.js (its sandboxed connector). The components call
  // window.dashboard.query(spec): here that method reads the state instead of asking the Host.
  function useInstantEngine(dashboard) {
    if (dashboard && !dashboard.instant) {
      dashboard.instant = true;
      dashboard.query = (spec) => Promise.resolve(dashboard.whenReady).then(() => instantQuery(spec));
    }
  }
  document.addEventListener('dashboard-ready', () => useInstantEngine(window.dashboard));
  useInstantEngine(window.dashboard);

  // ---- what the frame shows around the components ----
  // Under each chart of the thread: the time of its figures, read from the state (display only, not in the document)
  function annotate(root) {
    for (const element of root.querySelectorAll('[table^="q_"]')) {
      if (element.nextElementSibling?.classList.contains('figures-time')) {
        continue;
      }
      const note = document.createElement('p');
      note.className = 'figures-time';
      try {
        note.textContent = `Figures of ${timeOf(readEntry(element.getAttribute('table')).computed_at)}, kept in the conversation (${element.getAttribute('table')})`;
      }
      catch (error) {
        note.textContent = error.message;
      }
      element.after(note);
    }
  }

  // A card of a dashboard (conversation.css of BI Components): the whole card is a button, which asks the Host to
  // open this version
  const DASHBOARD_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/></svg>';
  customElements.define('bi-artifact-card', class extends HTMLElement {
    connectedCallback() {
      if (this.firstChild) {
        return;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.innerHTML = `<span class="bic-artifact-card-icon">${DASHBOARD_ICON}</span><span class="bic-artifact-card-text"><b></b><small></small></span><span class="bic-artifact-card-open">Open</span>`;
      button.querySelector('b').textContent = this.getAttribute('title') || 'Dashboard';
      button.querySelector('small').textContent = `Dashboard · Version ${this.getAttribute('version') || '1'}`;
      button.onclick = () => post({ type: 'open-artifact', ref: this.getAttribute('ref'), version: Number(this.getAttribute('version')) || 1 });
      this.append(button);
    }
  });

  function message({ id, role, delta, html, done, pending }) {
    let element = [...document.querySelectorAll('bi-message')].find((item) => item.id === id);
    if (!element) {
      element = document.createElement('bi-message');
      element.id = id;
      element.setAttribute('from', role === 'user' ? 'user' : 'assistant');
      thread().append(element);  // after everything: the state entries are in the text too, after their message
    }
    if (pending) {
      // The agent thinks: conversation.css draws a loader in the empty message, until its first piece of text
      element.setAttribute('pending', '');
      stats.pending += 1;
    }
    else if (done) {
      element.removeAttribute('pending');
      element.removeAttribute('data-streaming');
      element.innerHTML = html;
      annotate(element);
    }
    else {
      element.removeAttribute('pending');
      element.setAttribute('data-streaming', '');
      stats.streamed[id] = (stats.streamed[id] || 0) + 1;
      let text = element.querySelector('.streaming-text');
      if (!text) {
        text = document.createElement('p');
        text.className = 'streaming-text';
        const pending = document.createElement('p');
        pending.className = 'pending';
        pending.textContent = 'Chart coming once the message is checked…';
        element.append(text, pending);
      }
      text.textContent += delta;
    }
    element.scrollIntoView({ block: 'end' });
  }

  addEventListener('message', (event) => {
    const data = event.data;
    if (event.source !== parent || !data || typeof data.type !== 'string') {
      return;
    }
    if (data.type === 'conversation') {
      document.body.innerHTML = data.html;
      annotate(document.body);
      document.querySelector('bi-message:last-of-type')?.scrollIntoView({ block: 'end' });
    }
    else if (data.type === 'state') {
      const script = document.createElement('script');
      script.type = 'application/json';
      script.dataset.biState = data.id;
      script.textContent = JSON.stringify(data.entry);
      thread().append(script);
    }
    else if (data.type === 'message') {
      message(data);
    }
    else if (data.type === 'artifact-opened') {
      for (const card of document.querySelectorAll('bi-artifact-card')) {
        const open = card.getAttribute('ref') === data.ref && Number(card.getAttribute('version')) === data.version;
        card.toggleAttribute('data-open', open);
        card.querySelector('button')?.setAttribute('aria-current', String(open));
      }
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => post({ type: 'ready' }));
  }
  else {
    post({ type: 'ready' });
  }
})();
