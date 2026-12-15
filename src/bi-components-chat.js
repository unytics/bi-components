// The chat kit of BI Components: an optional starting point for a conversational app, to copy and adapt. A thread of
// messages, a composer, the calls of the model folded under each answer, its frozen visuals each in a sandboxed
// frame (mountVisual), and a panel for the live dashboards it saves (mountArtifactPanel). Its look is chat.css.
//
//   import { createChat } from 'bi-components/chat';            // dist/bi-components-chat.js, next to bi-components-host.js
//   const chat = createChat(document.getElementById('chat'), { api: '/api' });
//
// It renders the parts of bi_components.agent (`run_turn`): { type: 'text' | 'tool' | 'visual' | 'artifact', ... }.
// With `api`, it asks POST <api>/ask { question, history } -> { parts, history, title }, and the panel asks
// POST <api>/queries, one request per query; `python -m bi_components chat` serves both. Or give `ask(request)` and
// `resolveQuery(spec)` of your own. Not in bi-components.js nor in the host module: a page that brings its own chat
// (Open WebUI, the AI SDK, an MCP App) never loads it.
import { mountVisual, mountArtifactPanel, httpResolver } from './bi-components-host.js';

const ICONS = {
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  retry: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  send: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  expand: '<path d="M15 3h6v6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/><path d="M9 21H3v-6"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  dashboard: '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
};
export const icon = (name, size = 16, stroke = 1.75) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || name}</svg>`;
export const escapeHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const paragraphs = (text) => text.split(/\n{2,}/).map((part) => `<p>${escapeHtml(part)}</p>`).join('');

const TEXTS = {
  title: 'New chat',
  placeholder: 'Reply...',
  newChat: 'New chat',
  send: 'Send',
  status: '',
  note: '',
  dashboard: 'Dashboard',
  back: 'Chat',
  backTitle: 'Back to the conversation',
  expand: 'Expand',
  expandTitle: 'Show the dashboard alone, without the conversation',
  shrink: 'Show conversation',
  shrinkTitle: 'Bring the conversation back',
  close: 'Close the dashboard',
  copy: 'Copy',
  retry: 'Retry',
  copied: 'Copied',
  noCopy: 'Copy is not available here',
  answering: 'The model is answering',
  noAnswer: 'The model gave no answer.',
  failed: 'The model could not answer. Try again in a moment.',
  noModel: 'No model is connected.',
  card: 'Dashboard',
  open: 'Open',
  version: 'Version',
};

// The dashboards of a conversation: each artifact (id), with its versions in the order they were saved
export function artifactsOf(conversation) {
  const found = new Map();
  for (const message of conversation?.messages || []) {
    for (const part of message.parts || []) {
      if (part.type === 'artifact') {
        found.set(part.id, [...(found.get(part.id) || []), part]);
      }
    }
  }
  return found;
}

// The calls of the model, one line each: what it sent (never the HTML, shown by the visual or the panel) and what came back
export function toolCallsHtml(calls) {
  const names = Array.from(new Set(calls.map((call) => call.name))).join(', ');
  const refused = calls.filter((call) => call.error).length;
  return `<bi-tool-calls><details><summary>${calls.length} ${calls.length === 1 ? 'call' : 'calls'}: ${escapeHtml(names)}${refused ? ` (${refused} refused)` : ''}</summary><ol>${calls.map((call) =>
    `<li${call.error ? ' data-error' : ''}><b>${escapeHtml(call.name)}</b>${call.input ? `<code>${escapeHtml(call.input)}</code>` : ''}<code>${escapeHtml(call.output)}</code></li>`).join('')}</ol></details></bi-tool-calls>`;
}

// `settings`:
//   - api: the address of the endpoints (`<api>/ask`, `<api>/queries`); or ask(request) and resolveQuery(spec);
//   - body(): what goes with each question and each query besides them (who is looking, the engine...);
//   - conversation: the one shown first, { id, title, messages, history }; a new one by default;
//   - visual: the options of mountVisual (resources, lang, theme); dashboard: those of the panel's embedDashboard;
//   - state(artifact, current): the state a live dashboard opens with;
//   - texts: the words of the interface (TEXTS); status, note: the line of the composer, the line under it (HTML);
//     connected: the dot of the status in green;
//   - newChatButton: true for a New chat button (+) in the composer, for a page with no list of conversations of
//     its own (off by default: a + in a composer reads as attaching a file);
//   - onSubmit(question): false to keep the question (a dialog of your own); onNewChat(), onRetry(message),
//     onAnswer(conversation), onWide(wide), onOpen(conversation): your hooks.
// Returns the chat: { root, main, header, title, thread, composer, panel, conversation, open, send, showArtifact,
// setTheme, toast, render, destroy }.
export function createChat(root, settings = {}) {
  const texts = { ...TEXTS, ...settings.texts };
  const narrow = () => root.ownerDocument.defaultView.matchMedia(settings.narrow || '(max-width: 920px)').matches;
  const body = () => (typeof settings.body === 'function' ? settings.body() : settings.body || {});
  const api = settings.api === undefined ? null : String(settings.api).replace(/\/$/, '');
  const ask = settings.ask || (api !== null && (async (request) => {
    const response = await fetch(`${api}/ask`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body(), ...request }) });
    if (!response.ok) {
      throw new Error(response.status === 404 ? texts.noModel : texts.failed);
    }
    return response.json();
  }));
  const resolveQuery = settings.resolveQuery || (api !== null ? httpResolver(`${api}/queries`, { body }) : null);
  let seq = 0;
  const fresh = () => ({ id: `chat-${++seq}`, title: texts.title, messages: [], history: [], live: true });

  root.classList.add('bic-chat');
  root.dataset.panel = 'closed';
  root.dataset.wide = 'false';
  root.innerHTML = `<main class="bic-chat-main">
  <bi-panel-header class="bic-chat-header">
    <bi-panel-title class="bic-chat-title"><span data-slot="title"></span></bi-panel-title>
    <bi-panel-actions><button type="button" data-action="open-panel" hidden>${icon('dashboard')}${escapeHtml(texts.dashboard)}</button></bi-panel-actions>
  </bi-panel-header>
  <div class="bic-chat-scroll"><bi-conversation class="bic-chat-thread"></bi-conversation></div>
  <div class="bic-chat-composer-wrap">
    <form class="bic-chat-composer">
      <textarea rows="1" placeholder="${escapeHtml(texts.placeholder)}" aria-label="${escapeHtml(texts.placeholder.replace(/\.+$/, ''))}"></textarea>
      <div class="bic-chat-composer-bar">
        ${settings.newChatButton ? `<button type="button" class="bic-chat-icon" data-action="new-chat" title="${escapeHtml(texts.newChat)}" aria-label="${escapeHtml(texts.newChat)}">${icon('plus', 18)}</button>` : ''}
        <span class="bic-chat-status"${settings.connected ? ' data-connected' : ''}>${settings.status ?? escapeHtml(texts.status)}</span>
        <button type="submit" class="bic-chat-send" title="${escapeHtml(texts.send)}" aria-label="${escapeHtml(texts.send)}" disabled>${icon('send', 18, 2.25)}</button>
      </div>
    </form>
    <p class="bic-chat-note">${settings.note ?? escapeHtml(texts.note)}</p>
  </div>
</main>
<bi-artifact-panel role="region" aria-label="${escapeHtml(texts.dashboard)}"></bi-artifact-panel>`;
  const $ = (selector) => root.querySelector(selector);
  const scroll = $('.bic-chat-scroll');
  const thread = $('.bic-chat-thread');
  const form = $('.bic-chat-composer');
  const input = form.querySelector('textarea');

  const chat = {
    root, main: $('.bic-chat-main'), header: $('.bic-chat-header'), title: $('.bic-chat-title'), thread, composer: form,
    conversation: settings.conversation || fresh(), asking: false, visuals: [], theme: settings.visual?.theme || 'light',
  };
  const selected = new Map();  // conversation id -> { id, index } of the dashboard in the panel (its last one by default)

  // The panel: the live dashboard of the conversation, its views, its versions; back, expand and close around it
  const panel = mountArtifactPanel($('bi-artifact-panel'), {
    resolveQuery: resolveQuery || undefined,
    options: settings.dashboard,
    state: settings.state,
    labels: settings.labels,
    onCopy: copy,
    onVersion(artifact, index) {
      selected.set(chat.conversation.id, { id: artifact.id, index });
      markCards();
    },
    onView: (id) => settings.onView?.(id),
  });
  chat.panel = panel;
  panel.header.insertAdjacentHTML('afterbegin', `<button type="button" class="bic-chat-back" data-action="close-panel" title="${escapeHtml(texts.backTitle)}" aria-label="${escapeHtml(texts.backTitle)}">${icon('left', 18)}<span class="bic-chat-back-label">${escapeHtml(texts.back)}</span></button>`);
  panel.actions.insertAdjacentHTML('beforeend', `<button type="button" class="bic-chat-wide-on" data-action="toggle-wide" title="${escapeHtml(texts.expandTitle)}">${icon('expand')}${escapeHtml(texts.expand)}</button>
    <button type="button" class="bic-chat-wide-off" data-action="toggle-wide" title="${escapeHtml(texts.shrinkTitle)}">${icon('chat')}${escapeHtml(texts.shrink)}</button>
    <button type="button" class="bic-chat-icon bic-chat-close" data-action="close-panel" title="${escapeHtml(texts.close)}" aria-label="${escapeHtml(texts.close)}">${icon('close', 18)}</button>`);

  function toast(text) {
    chat.toastElement?.remove();
    chat.toastElement = Object.assign(root.ownerDocument.createElement('div'), { className: 'bic-chat-toast', textContent: text });
    root.append(chat.toastElement);
    setTimeout(() => chat.toastElement?.remove(), 1600);
  }

  function copy(text) {
    (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(() => toast(texts.copied), () => toast(texts.noCopy));
  }

  // --- the thread ---

  function messageElement(message, number) {
    const element = root.ownerDocument.createElement('bi-message');
    element.setAttribute('from', message.role);
    if (message.role === 'user') {
      element.textContent = message.text;
      return element;
    }
    if (message.pending) {
      element.setAttribute('pending', '');
      element.setAttribute('aria-label', texts.answering);
      return element;
    }
    const parts = message.parts || [];
    const html = [];
    const visuals = [];
    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index];
      if (part.type === 'text') {
        html.push(paragraphs(part.text));
      }
      else if (part.type === 'tool') {
        const calls = [part];
        while (parts[index + 1]?.type === 'tool') {
          calls.push(parts[++index]);
        }
        html.push(toolCallsHtml(calls));
      }
      else if (part.type === 'visual') {
        html.push(`<bi-visual>${part.title ? `<figcaption>${escapeHtml(part.title)}</figcaption>` : ''}<div data-visual="${visuals.length}"></div></bi-visual>`);
        visuals.push(part);
      }
      else if (part.type === 'artifact') {
        html.push(`<bi-artifact-card><button type="button" data-action="show-artifact" data-id="${escapeHtml(part.id)}" data-version="${escapeHtml(part.version)}">
          <span class="bic-artifact-card-icon">${icon('dashboard', 20, 1.5)}</span>
          <span class="bic-artifact-card-text"><b>${escapeHtml(part.title)}</b><small>${escapeHtml(texts.card)} · ${escapeHtml(texts.version)} ${escapeHtml(part.version)}</small></span>
          <span class="bic-artifact-card-open">${escapeHtml(texts.open)}</span></button></bi-artifact-card>`);
      }
    }
    html.push(`<div class="bic-chat-actions">
      <button type="button" class="bic-chat-icon small" data-action="copy-message" data-number="${number}" title="${escapeHtml(texts.copy)}" aria-label="${escapeHtml(texts.copy)}">${icon('copy', 15)}</button>
      ${settings.onRetry ? `<button type="button" class="bic-chat-icon small" data-action="retry" data-number="${number}" title="${escapeHtml(texts.retry)}" aria-label="${escapeHtml(texts.retry)}">${icon('retry', 15)}</button>` : ''}
    </div>`);
    element.innerHTML = html.join('');
    // Mounted once the element is in the page (embedDashboard writes its frame there)
    element.mountVisuals = () => visuals.forEach((part, index) => {
      chat.visuals.push(mountVisual(element.querySelector(`[data-visual="${index}"]`), part, { ...settings.visual, theme: chat.theme }));
    });
    return element;
  }

  function renderThread() {
    chat.visuals.forEach((visual) => visual.destroy());
    chat.visuals = [];
    $('[data-slot="title"]').textContent = chat.conversation.title;
    const elements = chat.conversation.messages.map(messageElement);
    thread.replaceChildren(...elements);
    elements.forEach((element) => element.mountVisuals?.());
  }

  // The card of the dashboard on screen
  function markCards() {
    const current = panel.artifact;
    for (const button of root.querySelectorAll('[data-action="show-artifact"]')) {
      button.setAttribute('aria-current', String(Boolean(current) && button.dataset.id === current.id && Number(button.dataset.version) === current.version));
    }
  }

  // --- the panel ---

  function renderPanel() {
    const all = artifactsOf(chat.conversation);
    const chosen = selected.get(chat.conversation.id);
    const versions = all.get(chosen?.id) || Array.from(all.values()).at(-1) || [];
    const index = chosen && all.has(chosen.id) ? Math.min(Math.max(chosen.index, 0), versions.length - 1) : versions.length - 1;
    const artifact = versions[index] || null;
    panel.show(artifact, versions);
    $('[data-action="open-panel"]').hidden = root.dataset.panel === 'open';
    markCards();
  }

  function setPanel(open) {
    root.dataset.panel = open ? 'open' : 'closed';
    renderPanel();
  }

  function setWide(wide) {
    root.dataset.wide = String(wide);
    settings.onWide?.(wide);
  }

  function open(conversation) {
    chat.conversation = conversation;
    root.dataset.panel = !narrow() && artifactsOf(conversation).size > 0 ? 'open' : 'closed';
    if (panel.view !== 'preview') {
      panel.setView('preview');
    }
    renderThread();
    renderPanel();
    scroll.scrollTop = 0;
    settings.onOpen?.(conversation);
  }

  async function send(question) {
    const conversation = chat.conversation;
    const pending = { role: 'assistant', pending: true };
    conversation.messages.push({ role: 'user', text: question }, pending);
    chat.asking = true;
    const shown = [messageElement(conversation.messages.at(-2), conversation.messages.length - 2), messageElement(pending, conversation.messages.length - 1)];
    thread.append(...shown);
    scroll.scrollTop = scroll.scrollHeight;
    let message;
    try {
      if (!ask) {
        throw new Error(texts.noModel);
      }
      const answer = await ask({ question, history: conversation.history || [] });
      conversation.history = answer.history;
      if (conversation.title === texts.title && answer.title) {
        conversation.title = answer.title;
      }
      message = { role: 'assistant', parts: answer.parts?.length ? answer.parts : [{ type: 'text', text: texts.noAnswer }] };
    }
    catch (error) {
      message = { role: 'assistant', parts: [{ type: 'text', text: error.message || texts.failed }] };
    }
    conversation.messages[conversation.messages.indexOf(pending)] = message;
    chat.asking = false;
    const saved = message.parts.some((part) => part.type === 'artifact');
    if (saved) {
      selected.delete(conversation.id);  // the newest dashboard
    }
    if (chat.conversation === conversation) {
      const element = messageElement(message, conversation.messages.length - 1);
      shown[1].replaceWith(element);
      element.mountVisuals?.();
      if (saved && !narrow()) {
        root.dataset.panel = 'open';
        if (panel.view !== 'preview') {
          panel.setView('preview');
        }
      }
      renderPanel();
      $('[data-slot="title"]').textContent = conversation.title;
      scroll.scrollTop = scroll.scrollHeight;
    }
    settings.onAnswer?.(conversation, message);
    return message;
  }

  const actions = {
    'new-chat': () => (settings.onNewChat ? settings.onNewChat() : (open(fresh()), input.focus())),
    'open-panel': () => setPanel(true),
    'close-panel': () => {
      if (root.dataset.wide === 'true') {
        setWide(false);
      }
      setPanel(false);
    },
    'toggle-wide': () => setWide(root.dataset.wide !== 'true'),
    'copy-message': (target) => {
      const message = chat.conversation.messages[Number(target.dataset.number)];
      copy((message.parts || []).filter((part) => part.type === 'text').map((part) => part.text).join('\n\n'));
    },
    retry: (target) => settings.onRetry?.(chat.conversation.messages[Number(target.dataset.number)]),
    'show-artifact': (target) => {
      const versions = artifactsOf(chat.conversation).get(target.dataset.id) || [];
      selected.set(chat.conversation.id, { id: target.dataset.id, index: versions.findIndex((part) => part.version === Number(target.dataset.version)) });
      root.dataset.panel = 'open';
      if (panel.view !== 'preview') {
        panel.setView('preview');
      }
      renderPanel();
    },
  };
  const onClick = (event) => {
    const target = event.target.closest('[data-action]');
    if (target && !target.disabled && root.contains(target) && actions[target.dataset.action]) {
      actions[target.dataset.action](target, event);
    }
  };
  root.addEventListener('click', onClick);

  // The composer: Enter sends, Shift+Enter is a new line; it grows with the text
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
    form.querySelector('.bic-chat-send').disabled = input.value.trim() === '';
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const question = input.value.trim();
    if (settings.onSubmit?.(question) === false || !question || chat.asking) {
      return;
    }
    input.value = '';
    input.dispatchEvent(new Event('input'));
    send(question);
  });

  Object.assign(chat, {
    open,
    send,
    toast,
    copy,
    setPanel,
    setWide,
    render: () => { renderThread(); renderPanel(); },
    renderPanel,
    showArtifact(id, version) {
      actions['show-artifact']({ dataset: { id, version: String(version) } });
    },
    // Pushed to the running dashboards: no reload, no flicker, no query
    setTheme(mode) {
      chat.theme = mode;
      for (const dashboard of [panel.dashboard, ...chat.visuals]) {
        dashboard.setState({ theme: { ...dashboard.state.theme, mode } });
      }
    },
    destroy() {
      root.removeEventListener('click', onClick);
      chat.visuals.forEach((visual) => visual.destroy());
      panel.destroy();
      root.replaceChildren();
    },
  });
  open(chat.conversation);
  return chat;
}
