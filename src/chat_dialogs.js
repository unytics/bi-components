// The windows of the chat kit: with whom an object is shared, the versions of an artifact, its sends, its schedules,
// and the destinations of the person. Native <dialog>s, in the chat. What may be done is decided by the server (the `actions` of the object, asked again by each
// route); what it refuses is said in the window, under the field.
import { escapeHtml } from './conversation_host.js';

// The outputs of a dashboard, by the name of what they are
const OUTPUTS = { email: 'Email', teams: 'Teams', slack: 'Slack', google_chat: 'Google Chat', xlsx: 'Excel', png: 'PNG' };
const FAILED = '<p class="bic-chat-dialog-error" role="alert" hidden></p>';

const button = (action, text, { style = 'bic-chat-plain', data = '' } = {}) =>
  `<button type="button" class="${style}" data-do="${action}" ${data}>${escapeHtml(text)}</button>`;

// `client`: createClient; `texts`: the words of the kit; `fill`: puts values in a text; `icon`: its icons;
// `lang()`: the language of the page; `onVersion(id, version)`: shows a version; `onChange(kind, id, actions)`: what
// the person may still do with it (none: it is no longer theirs to see); `body()`: what goes with a send (createChat).
export function mountDialogs(root, { client, texts, fill, icon, lang, body, onVersion, onChange }) {
  let dialog = null;

  // `back`: the window this one came from, opened again when it closes
  function open(title, html, { focus, back } = {}) {
    dialog?.remove();
    const opener = root.ownerDocument.activeElement;
    dialog = Object.assign(root.ownerDocument.createElement('dialog'), { className: 'bic-chat-dialog' });
    dialog.setAttribute('aria-label', title);
    dialog.innerHTML = `<header><h2>${escapeHtml(title)}</h2><button type="button" class="bic-chat-icon" data-do="close" title="${escapeHtml(texts.closeWindow)}" aria-label="${escapeHtml(texts.closeWindow)}">${icon('close', 18)}</button></header><div class="bic-chat-dialog-body">${html}</div>`;
    root.append(dialog);
    const own = dialog;
    own.addEventListener('close', () => { own.remove(); if (dialog === own) { dialog = null; } if (opener?.isConnected) { opener.focus(); } back?.(); });
    own.addEventListener('click', (event) => { if (event.target === own || event.target.closest('[data-do="close"]')) { own.close(); } });
    own.showModal();
    if (focus) { own.querySelector(focus)?.focus(); }
    return own;
  }

  const when = (date) => (Number.isFinite(Date.parse(date)) ? new Intl.DateTimeFormat(lang(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(date)) : '');

  // --- with whom ---

  // `kind`: artifacts, skills or destinations
  async function share(kind, id, title, back) {
    let sharing = await client.sharing.open(kind, id);
    const list = `bic-people-${Math.random().toString(36).slice(2)}`;
    const own = open(fill(texts.shareTitle, { title }), `<form>
      <label>${escapeHtml(texts.shareWith)}<input name="principal" required maxlength="200" autocomplete="off" ${sharing.directory ? `list="${list}"` : ''}></label>
      <datalist id="${list}"></datalist>
      <label>${escapeHtml(texts.shareLevel)}<select name="level">${sharing.levels.map((level) => `<option value="${escapeHtml(level.id)}">${escapeHtml(level.label)}</option>`).join('')}</select></label>
      <button type="submit" class="bic-chat-primary">${escapeHtml(texts.share)}</button>
      <p class="bic-chat-dialog-error" role="alert" hidden></p>
    </form><ul class="bic-chat-people"></ul>`, { focus: 'input', back });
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

  // What a send or a test gave, under the button
  function say(error, text, ok = false) {
    error.textContent = text;
    error.hidden = !text;
    error.className = ok ? 'bic-chat-dialog-note' : 'bic-chat-dialog-error';
  }

  // The button clicked, while the server works: it turns, and is not clicked twice
  function busy(clicked, on) {
    if (!clicked) { return; }
    clicked.disabled = on;
    if (on) { clicked.setAttribute('aria-busy', 'true'); return; }
    clicked.removeAttribute('aria-busy');
    if (clicked.isConnected && root.ownerDocument.activeElement === root.ownerDocument.body) { clicked.focus(); }
  }

  // --- its sends and its schedules ---

  // The window of an artifact: its Schedules, what each sends and where, sent at once too (Send now), and its Sends.
  // Without schedules (Caller.schedules): what to send and where, sent now.
  async function send(id, title, version) {
    const known = await client.artifacts.sendable(id, version);
    const may = (action) => known.actions.includes(action);
    let sends = known.sends;
    let { schedules = null, time_step: step = 1 } = known.schedules ? await client.schedules.list(id) : {};
    const toEmails = (output) => may('email_list') && ['email', 'xlsx', 'png'].includes(output.kind);
    const names = known.outputs.map((one) => ({ ...one, label: one.name === one.kind ? OUTPUTS[one.kind] : `${OUTPUTS[one.kind]} (${one.name})` }));
    const labelOf = (name) => names.find((output) => output.name === name)?.label || name;
    const people = `bic-emails-${Math.random().toString(36).slice(2)}`;
    const tabs = [['plans', schedules ? texts.schedules : texts.send], sends && ['sends', texts.sends]].filter(Boolean);
    const own = open(fill(schedules ? texts.scheduleTitle : texts.sendTitle, { title }), `${tabs.length > 1 ? `<div class="bic-chat-dialog-tabs" role="tablist">${tabs.map(([name, text]) => `<button type="button" role="tab" data-tab="${name}">${escapeHtml(text)}</button>`).join('')}</div>` : ''}
      <div data-part="plans"></div><ul class="bic-chat-people" data-sends data-part="sends" hidden></ul><datalist id="${people}"></datalist>`);
    const plans = own.querySelector('[data-part="plans"]');
    const list = own.querySelector('[data-part="sends"]');
    const emailsOf = (input) => input.value.split(/[\s,;]+/).filter(Boolean);

    function renderSends() {
      list.innerHTML = sends?.length ? sends.map((one) => `<li><span><b>${escapeHtml(labelOf(one.output))} → ${escapeHtml(one.destination_name)}</b><small>${
        escapeHtml([when(one.at), one.person, `${texts.version} ${one.version}`, one.action === 'scheduled_send' ? texts.scheduled : ''].filter(Boolean).join(' · '))}</small>${
        one.ok ? '' : `<small class="bic-chat-dialog-error">${escapeHtml(one.message)}</small>`}</span><small>${one.ok ? '✓' : '✕'}</small></li>`).join('') : `<li>${escapeHtml(texts.noSend)}</li>`;
    }
    function show(name) {
      for (const one of own.querySelectorAll('[role="tab"]')) { one.setAttribute('aria-selected', String(one.dataset.tab === name)); }
      for (const one of own.querySelectorAll('[data-part]')) { one.hidden = one.dataset.part !== name; }
    }

    // The schedule being written, {} for a new one. Open at once when there is none yet, or when none is kept here
    let editing = may('send') && !schedules?.length ? {} : null;
    let deleting = null;
    let picked = false;    // the version was chosen by hand
    const weekday = (day, style) => new Intl.DateTimeFormat(lang(), { weekday: style, timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, day)));   // 2024 began on a Monday
    const daysOf = (one) => (one.every === 'week' ? one.weekdays.map((day) => weekday(day, 'long')).join(', ') : one.every === 'month' ? fill(texts.scheduleOnDay, { day: one.day }) : texts.everyDay);
    const goesTo = (one) => one.deliveries.map((item) => `${labelOf(item.output)} → ${item.emails ? item.emails.join(', ') : item.name}`).join(' · ');
    // Each output with each place it may go: one box each
    const choices = known.outputs.flatMap((output) => [...known.destinations.filter((one) => one.outputs.includes(output.kind) && !one.off).map((one) => ({ output: output.name, destination: one.id, name: one.name, personal: one.personal })),
      ...(toEmails(output) ? [{ output: output.name, name: texts.sendEmails }] : [])]);
    const stateOf = (one) => (one.on ? fill(texts.scheduleNext, { date: when(one.next) }) : one.suspended_by && one.suspended_by !== known.person ? fill(texts.suspendedBy, { name: one.suspended_by }) : texts.suspended);

    function renderPlans() {
      if (editing) { plans.innerHTML = planFormHtml(editing); markPlanForm(); return; }
      plans.innerHTML = `<ul class="bic-chat-people wrapped" data-sends>${schedules.map((one) => {
        if (deleting === one.id) {
          return `<li data-id="${escapeHtml(one.id)}"><span>${escapeHtml(texts.confirmDeleteSchedule)}</span><span>${button('delete-plan', texts.delete, { style: 'bic-chat-danger' })} ${button('keep-plan', texts.cancel)}</span>${FAILED}</li>`;
        }
        const small = (action, name, text) => `<button type="button" class="bic-chat-icon small" data-do="${action}" title="${escapeHtml(text)}" aria-label="${escapeHtml(text)}">${icon(name, 15)}</button>`;
        const can = (action) => one.actions.includes(action);
        return `<li data-id="${escapeHtml(one.id)}"><span><b>${escapeHtml(fill(texts.scheduleAt, { days: daysOf(one), time: one.time, timezone: one.timezone }))}</b><small>${escapeHtml(goesTo(one))}</small><small>${
          escapeHtml([fill(texts.scheduleRights, { name: one.author }), one.version === null ? texts.latestVersion : `${texts.version} ${one.version}`, stateOf(one)].join(' · '))}</small>${
          one.last ? `<small class="${one.last.ok ? '' : 'bic-chat-dialog-error'}">${escapeHtml(`${one.last.ok ? '✓' : '✕'} ${when(one.last.at)}: ${one.last.message}`)}</small>` : ''}</span><span>${
          can('turn') ? button('turn', one.on ? texts.suspend : texts.resume) : ''}${can('edit') ? small('edit-plan', 'pencil', texts.edit) : ''}${can('delete') ? small('ask-delete-plan', 'trash', texts.delete) : ''}</span>${FAILED}</li>`;
      }).join('') || `<li>${escapeHtml(texts.noSchedule)}</li>`}</ul>${may('send') ? `<div class="bic-chat-dialog-actions">${button('destinations', texts.destinations)}${button('add-plan', texts.addSchedule)}</div>` : ''}`;
    }

    function planFormHtml(one) {
      const zone = one.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
      const zones = `bic-zones-${people}`;
      const had = (choice) => (one.deliveries || []).some((item) => item.output === choice.output && (item.emails ? !choice.destination : item.destination === choice.destination));
      const emails = Array.from(new Set((one.deliveries || []).flatMap((item) => item.emails || []))).join(', ');
      const numbers = Array.from(new Set([version, one.version ?? version])).sort((a, b) => b - a);
      const recurrence = schedules ? `<label class="wide">${escapeHtml(texts.scheduleEvery)}<select name="every">${[['day', texts.everyDay], ['week', texts.everyWeek], ['month', texts.everyMonth]].map(([value, text]) => `<option value="${value}" ${one.every === value ? 'selected' : ''}>${escapeHtml(text)}</option>`).join('')}</select></label>
        <fieldset class="wide bic-chat-days" data-every="week">${[1, 2, 3, 4, 5, 6, 7].map((day) => `<label title="${escapeHtml(weekday(day, 'long'))}"><input type="checkbox" name="weekday" value="${day}" aria-label="${escapeHtml(weekday(day, 'long'))}" ${(one.weekdays?.length ? one.weekdays : [1]).includes(day) ? 'checked' : ''}><span>${escapeHtml(weekday(day, 'short'))}</span></label>`).join('')}</fieldset>
        <label class="wide" data-every="month">${escapeHtml(texts.scheduleDay)}<input name="day" type="number" min="1" max="28" value="${one.day || 1}"></label>
        <label>${escapeHtml(texts.scheduleTime)}<input name="time" type="time" required min="00:00" step="${Number(step) * 60}" value="${escapeHtml(one.time || '08:00')}"></label>
        <label>${escapeHtml(texts.scheduleZone)}<input name="timezone" required list="${zones}" autocomplete="off" value="${escapeHtml(zone)}"></label>
        <datalist id="${zones}">${(Intl.supportedValuesOf?.('timeZone') || []).map((name) => `<option value="${escapeHtml(name)}"></option>`).join('')}</datalist>` : '';
      const pinned = one.id && one.version !== null ? one.version : null;
      const versionHtml = schedules ? `<label class="wide">${escapeHtml(texts.scheduleVersion)}<select name="version"><option value="">${escapeHtml(texts.alwaysLatest)}</option>${
        numbers.map((number) => `<option value="${number}" ${number === pinned ? 'selected' : ''}>${escapeHtml(fill(texts.thisVersion, { version: number }))}</option>`).join('')}</select></label>` : '';
      return `<form data-form="schedule">${recurrence}
        <fieldset class="wide bic-chat-choices"><legend>${escapeHtml(texts.scheduleWhat)}</legend>${choices.map((choice, index) => `<label><input type="checkbox" name="choice" value="${index}" ${had(choice) || (choices.length === 1 && !one.id) ? 'checked' : ''}><span>${escapeHtml(`${labelOf(choice.output)} → ${choice.name}`)}</span></label>`).join('')
          || `<p class="bic-chat-dialog-note">${escapeHtml(texts.noDestination)}</p>`}</fieldset>
        <label class="wide" data-emails hidden>${escapeHtml(texts.sendEmails)}<input name="emails" autocomplete="off" spellcheck="false" value="${escapeHtml(emails)}" placeholder="${escapeHtml(texts.sendEmailsHint)}" ${known.directory ? `list="${people}"` : ''}></label>${versionHtml}
        <p class="bic-chat-dialog-note" data-others></p>${FAILED}
        <div class="bic-chat-dialog-actions">${button('destinations', texts.destinations)}${schedules?.length ? button('cancel-plan', texts.cancel) : ''}${
          button('send-now', texts.sendNow, { style: schedules ? 'bic-chat-plain' : 'bic-chat-primary' })}${schedules ? `<button type="submit" class="bic-chat-primary">${escapeHtml(texts.save)}</button>` : ''}</div>
      </form>`;
    }

    const chosenPlans = (written) => Array.from(written.querySelectorAll('[name="choice"]:checked')).map((box) => choices[Number(box.value)]);
    // Whether it goes to anyone but the person: what they read then has the rights of the person
    const toOthers = (written) => chosenPlans(written).some((choice) => (choice.destination ? !choice.personal : !emailsOf(written.emails).every((one) => one === known.person)));
    function markPlanForm() {
      const written = plans.querySelector('form');
      if (!written) { return; }
      const some = chosenPlans(written);
      for (const part of written.querySelectorAll('[data-every]')) { part.hidden = part.dataset.every !== written.every.value; }
      written.querySelector('[data-emails]').hidden = !some.some((choice) => !choice.destination);
      for (const one of written.querySelectorAll('[type="submit"], [data-do="send-now"]')) { one.disabled = !some.length; }
      const others = toOthers(written);
      // A new schedule: the latest version for oneself, this one for others, until the person chooses
      if (written.version && !editing.id && !picked) { written.version.value = others ? String(version) : ''; }
      const latest = written.version?.value === '';
      const editors = known.editors.length > 3 ? [...known.editors.slice(0, 3), '…'] : known.editors;
      written.querySelector('[data-others]').textContent = [others ? texts.scheduleOthers : schedules ? texts.scheduleMine : '',
        others && latest ? (editors.length ? fill(texts.scheduleLatestOf, { names: editors.join(', ') }) : texts.scheduleLatest) : ''].filter(Boolean).join(' ');
    }
    const deliveriesOf = (written) => chosenPlans(written).map((choice) => ({ output: choice.output, ...(choice.destination ? { destination: choice.destination } : { emails: emailsOf(written.emails) }) }));

    // Sent now, to what the form says; nothing of it is kept
    async function sendNow(written, clicked) {
      const place = written.querySelector('[role="alert"]');
      own.inert = true;
      busy(clicked, true);
      say(place, texts.sending, true);
      try {
        const chosen = written.version ? Number(written.version.value) || null : version;
        const done = await client.artifacts.send(id, { version: chosen, deliveries: deliveriesOf(written), body: body() });
        if (sends) { sends = [...done.sends, ...sends]; }
        say(place, done.sends.map((one) => `${one.ok ? '✓' : '✕'} ${done.sends.length > 1 ? `${one.destination_name}: ` : ''}${one.message}`).join(' · '), done.ok);
      }
      catch (failure) { say(place, failure.message || texts.failed); }
      own.inert = false;
      busy(clicked, false);
      renderSends();
    }

    // A change of the schedules; what the server refuses is said there, and what was typed is kept
    async function changePlans(part, clicked, work) {
      const place = part.querySelector('[role="alert"]');
      own.inert = true;
      busy(clicked, true);
      say(place, '');
      try {
        await work();
        ({ schedules, time_step: step = 1 } = await client.schedules.list(id));
        editing = deleting = null;
        renderPlans();
      }
      catch (failure) { say(place, failure.message || texts.failed); }
      own.inert = false;
      busy(clicked, false);
    }

    function savePlan(written, clicked) {
      const { every, day, time, timezone } = written;
      const schedule = {
        ...(editing.id ? { id: editing.id } : {}), version: Number(written.version.value) || null, every: every.value, time: time.value, timezone: timezone.value.trim(),
        ...(every.value === 'week' ? { weekdays: Array.from(written.querySelectorAll('[name="weekday"]:checked')).map((box) => Number(box.value)) } : {}),
        ...(every.value === 'month' ? { day: Number(day.value) } : {}),
        deliveries: deliveriesOf(written),
      };
      changePlans(written, clicked, () => client.schedules.save(id, schedule, { body: body() }));
    }

    // The addresses, completed by the directory of the host: after those already typed
    let asked = 0;
    own.addEventListener('input', async ({ target }) => {
      if (target.name !== 'emails') { return; }
      markPlanForm();
      if (!known.directory) { return; }
      const ticket = ++asked;
      await new Promise((resolve) => setTimeout(resolve, 150));
      const [, before, query] = /^(.*[\s,;])?([^\s,;]*)$/.exec(target.value);
      if (ticket !== asked || !query) { return; }
      const { entries = [] } = await client.directory(query).catch(() => ({}));
      if (ticket === asked) {
        own.querySelector(`#${people}`).innerHTML = entries.filter((one) => one.kind !== 'group').map((one) => `<option value="${escapeHtml(`${before || ''}${one.id}`)}">${escapeHtml(one.label)}</option>`).join('');
      }
    });
    own.addEventListener('change', ({ target }) => {
      if (target.name === 'version') { picked = true; }
      markPlanForm();
    });
    own.addEventListener('submit', (event) => {
      event.preventDefault();
      if (schedules) { savePlan(event.target, event.submitter); }
    });
    own.addEventListener('click', ({ target }) => {
      const clicked = target.closest('button');
      const { do: action, tab: name } = clicked?.dataset ?? {};
      const row = target.closest('li');
      const plan = schedules?.find((one) => one.id === row?.dataset.id);
      const start = (one) => { editing = one; picked = false; renderPlans(); plans.querySelector('select, input')?.focus(); };
      if (name) { show(name); }
      else if (action === 'destinations') {
        destinations(() => send(id, title, version)).catch((failure) => say(plans.querySelector('[role="alert"]'), failure.message || texts.failed));
      }
      else if (action === 'send-now') { sendNow(clicked.closest('form'), clicked); }
      else if (action === 'add-plan' || action === 'edit-plan') { start(plan || {}); }
      else if (action === 'cancel-plan') { editing = null; renderPlans(); }
      else if (action === 'ask-delete-plan' || action === 'keep-plan') { deleting = action === 'keep-plan' ? null : plan.id; renderPlans(); }
      else if (action === 'delete-plan') { changePlans(row, clicked, () => client.schedules.delete(plan.id)); }
      else if (action === 'turn') { changePlans(row, clicked, () => client.schedules.update(plan.id, { on: !plan.on }, { body: body() })); }
    });
    renderSends();
    renderPlans();
    show('plans');
    plans.querySelector('select, input, button')?.focus();
  }

  // --- the destinations ---

  async function destinations(back) {
    let known = await client.destinations.list();
    let form = null;   // the destination being edited, {} for a new one
    let deleting = null;
    const own = open(texts.destinations, `<p class="bic-chat-dialog-note">${escapeHtml(texts.destinationsText)}</p><ul class="bic-chat-people wrapped"></ul><div data-form-place></div>`, { back });
    const list = own.querySelector('ul');
    const place = own.querySelector('[data-form-place]');
    const small = (action, name, text, id) => `<button type="button" class="bic-chat-icon small" data-do="${action}" data-id="${escapeHtml(id)}" title="${escapeHtml(text)}" aria-label="${escapeHtml(text)}">${icon(name, 15)}</button>`;

    function render() {
      list.innerHTML = known.destinations.map((one) => {
        if (deleting === one.id) {
          return `<li data-id="${escapeHtml(one.id)}"><span>${escapeHtml(fill(texts.confirmDeleteDestination, { name: one.name }))}</span><span>${button('delete', texts.delete, { style: 'bic-chat-danger' })} ${button('keep', texts.cancel)}</span>${FAILED}</li>`;
        }
        const may = (action) => one.actions.includes(action);
        const who = one.personal ? '' : one.level ? `${one.level} · ${one.owner}` : texts.owner;
        return `<li data-id="${escapeHtml(one.id)}"><span><b>${escapeHtml(one.name)}</b><small>${escapeHtml([one.label, one.address, who].filter(Boolean).join(' · '))}</small>${one.off ? `<small>${escapeHtml(one.off)}</small>` : ''}</span><span>${
          may('use') && !one.off ? button('test', texts.test) : ''}${may('edit') ? small('edit', 'pencil', `${texts.edit}: ${one.name}`, one.id) : ''}${
          may('share') ? small('share', 'share', `${texts.share}: ${one.name}`, one.id) : ''}${may('delete') ? small('ask-delete', 'trash', `${texts.delete}: ${one.name}`, one.id) : ''}</span>${FAILED}</li>`;
      }).join('');
      place.innerHTML = form ? `<form data-form="destination">
        <label ${form.id ? 'class="wide"' : ''}>${escapeHtml(texts.destinationName)}<input name="name" required maxlength="60" autocomplete="off" value="${escapeHtml(form.name || '')}"></label>
        ${form.id ? '' : `<label>${escapeHtml(texts.destinationKind)}<select name="kind">${known.kinds.map((one) => `<option value="${escapeHtml(one.id)}">${escapeHtml(one.label)}</option>`).join('')}</select></label>`}
        <label class="wide">${escapeHtml(texts.destinationUrl)}<input name="url" type="url" autocomplete="off" spellcheck="false" ${form.id ? `placeholder="${escapeHtml(texts.destinationKeep)}"` : 'required placeholder="https://"'}></label>
        <p class="bic-chat-dialog-note">${escapeHtml(texts.destinationSecret)}</p>${FAILED}
        <div class="bic-chat-dialog-actions">${button('cancel', texts.cancel)}<button type="submit" class="bic-chat-primary">${escapeHtml(form.id ? texts.save : texts.addDestination)}</button></div>
      </form>` : known.may_add ? `<div class="bic-chat-dialog-actions">${button('add', texts.addDestination)}</div>` : '';
    }

    // A change; what the server refuses is said there, and what was typed is kept
    async function change(part, clicked, work) {
      const error = part.querySelector('[role="alert"]');
      own.inert = true;
      busy(clicked, true);
      say(error, '');
      try {
        await work();
        known = await client.destinations.list();
        form = deleting = null;
        render();
      }
      catch (failure) { say(error, failure.message || texts.failed); }
      own.inert = false;
      busy(clicked, false);
    }

    own.addEventListener('submit', (event) => {
      event.preventDefault();
      const { name, kind, url } = event.target;
      const typed = url.value.trim();
      change(event.target, event.submitter, () => (form.id
        ? client.destinations.update(form.id, { name: name.value.trim(), ...(typed ? { url: typed } : {}) })
        : client.destinations.add({ name: name.value.trim(), kind: kind.value, url: typed })));
    });
    own.addEventListener('click', async ({ target }) => {
      const action = target.closest('[data-do]')?.dataset.do;
      const row = target.closest('li');
      const one = known.destinations.find((item) => item.id === row?.dataset.id);
      if (action === 'add' || action === 'edit') { form = one || {}; render(); place.querySelector('input').focus(); }
      else if (action === 'cancel') { form = null; render(); }
      else if (action === 'ask-delete' || action === 'keep') { deleting = action === 'keep' ? null : one.id; render(); }
      else if (action === 'delete') { change(row, target.closest('button'), () => client.destinations.delete(one.id)); }
      else if (action === 'share') { share('destinations', one.id, one.name, () => destinations(back)).catch((failure) => say(row.querySelector('[role="alert"]'), failure.message || texts.failed)); }
      else if (action === 'test') {
        const error = row.querySelector('[role="alert"]');
        busy(target, true);
        const done = await client.destinations.test(one.id).catch((failure) => ({ ok: false, message: failure.message || texts.failed }));
        busy(target, false);
        say(error, `${done.ok ? '✓' : '✕'} ${done.message}`, done.ok);
      }
    });
    render();
  }

  return { share, versions, send, destinations, close: () => dialog?.close() };
}
