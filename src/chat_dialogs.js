// The windows of the chat kit around an artifact or a skill: with whom it is shared, and its versions. Native
// <dialog>s, in the chat. What may be done is decided by the server (the `actions` of the object, asked again by each
// route); what it refuses is said in the window, under the field.
import { escapeHtml } from './conversation_host.js';

const button = (action, text, { style = 'bic-chat-plain', data = '' } = {}) =>
  `<button type="button" class="${style}" data-do="${action}" ${data}>${escapeHtml(text)}</button>`;

// `client`: createClient; `texts`: the words of the kit; `fill`: puts values in a text; `icon`: its icons;
// `lang()`: the language of the page; `onVersion(id, version)`: shows a version; `onChange(kind, id, actions)`: what
// the person may still do with it (none: it is no longer theirs to see).
export function mountDialogs(root, { client, texts, fill, icon, lang, onVersion, onChange }) {
  let dialog = null;

  function open(title, body, { focus } = {}) {
    dialog?.remove();
    const opener = root.ownerDocument.activeElement;
    dialog = Object.assign(root.ownerDocument.createElement('dialog'), { className: 'bic-chat-dialog' });
    dialog.setAttribute('aria-label', title);
    dialog.innerHTML = `<header><h2>${escapeHtml(title)}</h2><button type="button" class="bic-chat-icon" data-do="close" title="${escapeHtml(texts.closeWindow)}" aria-label="${escapeHtml(texts.closeWindow)}">${icon('close', 18)}</button></header><div class="bic-chat-dialog-body">${body}</div>`;
    root.append(dialog);
    const own = dialog;
    own.addEventListener('close', () => { own.remove(); if (dialog === own) { dialog = null; } if (opener?.isConnected) { opener.focus(); } });
    own.addEventListener('click', (event) => { if (event.target === own || event.target.closest('[data-do="close"]')) { own.close(); } });
    own.showModal();
    if (focus) { own.querySelector(focus)?.focus(); }
    return own;
  }

  const when = (date) => (Number.isFinite(Date.parse(date)) ? new Intl.DateTimeFormat(lang(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(date)) : '');

  // --- with whom ---

  // `kind`: artifacts or skills
  async function share(kind, id, title) {
    let sharing = await client.sharing.open(kind, id);
    const list = `bic-people-${Math.random().toString(36).slice(2)}`;
    const own = open(fill(texts.shareTitle, { title }), `<form>
      <label>${escapeHtml(texts.shareWith)}<input name="principal" required maxlength="200" autocomplete="off" ${sharing.directory ? `list="${list}"` : ''}></label>
      <datalist id="${list}"></datalist>
      <label>${escapeHtml(texts.shareLevel)}<select name="level">${sharing.levels.map((level) => `<option value="${escapeHtml(level.id)}">${escapeHtml(level.label)}</option>`).join('')}</select></label>
      <button type="submit" class="bic-chat-primary">${escapeHtml(texts.share)}</button>
      <p class="bic-chat-dialog-error" role="alert" hidden></p>
    </form><ul class="bic-chat-people"></ul>`, { focus: 'input' });
    const form = own.querySelector('form');
    const people = own.querySelector('ul');
    const error = own.querySelector('.bic-chat-dialog-error');
    form.level.value = sharing.levels.at(-1)?.id ?? '';   // the lowest one

    function render() {
      const may = sharing.actions.includes('transfer');
      const name = (one) => `<span><b>${escapeHtml(one.label || one.principal)}</b>${one.label ? `<small>${escapeHtml(one.principal)}</small>` : ''}</span>`;
      people.innerHTML = [`<li>${name({ principal: sharing.owner })}<small>${escapeHtml(texts.owner)}</small></li>`, ...sharing.shares.map((one) => {
        const known = sharing.levels.some((level) => level.id === one.level);
        return `<li>${name(one)}<select data-principal="${escapeHtml(one.principal)}" aria-label="${escapeHtml(`${texts.shareLevel}: ${one.label || one.principal}`)}">${known ? '' : `<option value="" selected>${escapeHtml(one.level)}</option>`}${
          sharing.levels.map((level) => `<option value="level:${escapeHtml(level.id)}" ${level.id === one.level ? 'selected' : ''}>${escapeHtml(level.label)}</option>`).join('')}<hr>${
          may && one.kind !== 'group' ? `<option value="transfer">${escapeHtml(texts.transfer)}</option>` : ''}<option value="remove">${escapeHtml(texts.unshare)}</option></select></li>`;
      })].join('');
    }

    // One change at a time; what the server refuses is said, and the list is as it was
    async function change(work) {
      error.hidden = true;
      form.inert = people.inert = true;
      try {
        sharing = { ...sharing, ...await work() };
        onChange(kind, id, sharing.actions);
        if (!sharing.actions.includes('share')) { own.close(); return false; }
        return true;
      }
      catch (failure) {
        error.textContent = failure.message || texts.failed;
        error.hidden = false;
        return false;
      }
      finally {
        form.inert = people.inert = false;
        render();
      }
    }

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (await change(() => client.sharing.share(kind, id, form.principal.value.trim(), form.level.value))) { form.principal.value = ''; }
      if (own.open) { form.principal.focus(); }
    });
    people.addEventListener('change', ({ target }) => {
      const { principal } = target.dataset;
      if (target.value === 'remove') { change(() => client.sharing.unshare(kind, id, principal)); }
      else if (target.value === 'transfer') { confirmTransfer(target.closest('li'), principal); }
      else if (target.value) { change(() => client.sharing.share(kind, id, principal, target.value.slice('level:'.length))); }
    });

    // The owner gives it away: asked once more
    function confirmTransfer(row, principal) {
      row.innerHTML = `<span>${escapeHtml(fill(texts.confirmTransfer, { name: principal }))}</span><span>${button('transfer', texts.transfer, { style: 'bic-chat-danger' })} ${button('keep', texts.cancel)}</span>`;
      row.querySelector('[data-do="transfer"]').addEventListener('click', () => change(() => client.sharing.transfer(kind, id, principal)));
      row.querySelector('[data-do="keep"]').addEventListener('click', render);
      row.querySelector('[data-do="keep"]').focus();
    }

    let asked = 0;
    form.principal.addEventListener('input', async () => {
      if (!sharing.directory) { return; }
      const ticket = ++asked;
      await new Promise((resolve) => setTimeout(resolve, 150));
      const query = form.principal.value.trim();
      if (ticket !== asked || !query) { return; }
      const { entries = [] } = await client.directory(query).catch(() => ({}));
      if (ticket === asked) {
        own.querySelector('datalist').innerHTML = entries.map((one) => `<option value="${escapeHtml(one.id)}">${escapeHtml(one.label)}</option>`).join('');
      }
    });
    render();
  }

  // --- its versions ---

  async function versions(id, title, shown) {
    let known = await client.artifacts.versions(id);
    const own = open(fill(texts.versionsTitle, { title }), '<div class="bic-chat-dialog-error" role="alert" hidden></div><ol class="bic-chat-versions" reversed></ol>');
    const error = own.querySelector('.bic-chat-dialog-error');
    const list = own.querySelector('ol');
    const latest = () => known.versions.at(-1).version;

    function render() {
      list.innerHTML = [...known.versions].reverse().map((one) => {
        const data = `data-version="${one.version}"`;
        return `<li ${one.version === shown ? 'aria-current="true"' : ''}><span><b>${escapeHtml(texts.version)} ${one.version}</b><small>${escapeHtml([one.author, when(one.created_at)].filter(Boolean).join(' · '))}</small></span><span>${
          one.version === shown ? '' : button('show', texts.open, { data })}${
          one.version !== latest() && known.actions.includes('restore') ? ` ${button('restore', texts.restore, { data })}` : ''}</span></li>`;
      }).join('');
    }

    async function restore(version) {
      error.hidden = true;
      list.inert = true;
      try {
        known = await client.artifacts.restore(id, version, latest());
        own.close();
        onVersion(id);
      }
      catch (failure) {
        error.innerHTML = failure.latest
          ? `<span>${escapeHtml(fill(texts.conflict, { name: failure.latest.author || texts.someone, date: when(failure.latest.created_at) }))}</span> ${button('reload', texts.reload)}`
          : escapeHtml(failure.message || texts.failed);
        error.hidden = false;
      }
      finally { list.inert = false; }
    }

    own.addEventListener('click', async (event) => {
      const target = event.target.closest('[data-do]');
      const version = Number(target?.dataset.version);
      if (target?.dataset.do === 'show') { own.close(); onVersion(id, version); }
      else if (target?.dataset.do === 'restore') { restore(version); }
      else if (target?.dataset.do === 'reload') {
        known = await client.artifacts.versions(id).catch(() => known);
        error.hidden = true;
        render();
      }
    });
    render();
  }

  return { share, versions, close: () => dialog?.close() };
}
