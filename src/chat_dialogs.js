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
// the person may still do with it (none: it is no longer theirs to see); `onSchedules(id)`: its schedules changed; `body()`: what goes with a send (createChat).
export function mountDialogs(root, { client, texts, fill, icon, lang, body, onVersion, onChange, onSchedules }) {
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

  // --- a send ---

  // The window of an artifact: Send, its Schedules, its Sends. `tab`: the one shown first
  async function send(id, title, version, tab) {
    const known = await client.artifacts.sendable(id, version);
    const may = (action) => known.actions.includes(action);
    let sends = known.sends;
    let { schedules = null, time_step: step = 1 } = may('schedule') ? await client.schedules.list(id) : {};
    const EMAILS = 'emails:';   // no id is: the choice of a list of addresses
    const toEmails = (output) => may('email_list') && ['email', 'xlsx', 'png'].includes(output.kind);
    const taking = (output) => known.destinations.filter((one) => one.outputs.includes(output.kind));
    const ready = (output) => taking(output).filter((one) => !one.off);
    const names = known.outputs.map((one) => ({ ...one, label: one.name === one.kind ? OUTPUTS[one.kind] : `${OUTPUTS[one.kind]} (${one.name})` }));
    const labelOf = (name) => names.find((output) => output.name === name)?.label || name;
    const people = `bic-emails-${Math.random().toString(36).slice(2)}`;
    const emailsHtml = (value = '') => `<label class="wide" data-emails hidden>${escapeHtml(texts.sendEmails)}<input name="emails" autocomplete="off" spellcheck="false" value="${escapeHtml(value)}" placeholder="${escapeHtml(texts.sendEmailsHint)}" ${known.directory ? `list="${people}"` : ''}></label>`;
    const tabs = [may('send') && ['send', texts.send], schedules && ['schedules', texts.schedules], sends && ['sends', texts.sends]].filter(Boolean);
    const own = open(fill(texts.sendTitle, { title }), `${tabs.length > 1 ? `<div class="bic-chat-dialog-tabs" role="tablist">${tabs.map(([name, text]) => `<button type="button" role="tab" data-tab="${name}">${escapeHtml(text)}</button>`).join('')}</div>` : ''}
      <form data-form="send" data-part="send">
        <label>${escapeHtml(texts.sendOutput)}<select name="output">${names.map((one) => `<option value="${escapeHtml(one.name)}">${escapeHtml(one.label)}</option>`).join('')}</select></label>
        <label>${escapeHtml(texts.sendTo)}<select name="destination"></select></label>${emailsHtml()}
        <p class="bic-chat-dialog-note" data-none>${escapeHtml(texts.noDestination)}</p>${FAILED}
        <div class="bic-chat-dialog-actions">${button('destinations', texts.destinations)}${button('test', texts.sendTest)}<button type="submit" class="bic-chat-primary">${escapeHtml(texts.sendNow)}</button></div>
      </form><div data-part="schedules" hidden></div><ul class="bic-chat-people" data-sends data-part="sends" hidden></ul><datalist id="${people}"></datalist>`, { focus: 'select' });
    const form = own.querySelector('form');
    const list = own.querySelector('[data-sends]');
    const error = form.querySelector('.bic-chat-dialog-error');
    const chosen = () => known.outputs.find((one) => one.name === form.output.value);
    const mine = () => ready(chosen()).find((one) => one.personal);
    const emailsOf = (input) => input.value.split(/[\s,;]+/).filter(Boolean);

    function render() {
      const all = taking(chosen());
      form.destination.innerHTML = all.map((one) => `<option value="${escapeHtml(one.id)}" ${one.off ? 'disabled' : ''}>${escapeHtml(one.off ? `${one.name} (${one.off})` : one.name)}</option>`).join('')
        + (toEmails(chosen()) ? `<option value="${EMAILS}">${escapeHtml(texts.sendEmails)}…</option>` : '');
      form.destination.value = ready(chosen())[0]?.id ?? (toEmails(chosen()) ? EMAILS : '');
      form.destination.disabled = form.querySelector('[type="submit"]').disabled = !form.destination.value;
      own.querySelector('[data-none]').hidden = all.length > 0 || toEmails(chosen());
      own.querySelector('[data-do="test"]').hidden = !mine();
      markEmails();
    }
    const markEmails = () => { form.querySelector('[data-emails]').hidden = form.destination.value !== EMAILS; };
    function renderSends() {
      list.innerHTML = sends?.length ? sends.map((one) => `<li><span><b>${escapeHtml(labelOf(one.output))} → ${escapeHtml(one.destination_name)}</b><small>${
        escapeHtml([when(one.at), one.person, `${texts.version} ${one.version}`, { test: texts.sendTested, scheduled_send: texts.scheduled }[one.action]].filter(Boolean).join(' · '))}</small>${
        one.ok ? '' : `<small class="bic-chat-dialog-error">${escapeHtml(one.message)}</small>`}</span><small>${one.ok ? '✓' : '✕'}</small></li>`).join('') : `<li>${escapeHtml(texts.noSend)}</li>`;
    }
    function show(name) {
      for (const one of own.querySelectorAll('[role="tab"]')) { one.setAttribute('aria-selected', String(one.dataset.tab === name)); }
      for (const one of own.querySelectorAll('[data-part]')) { one.hidden = one.dataset.part !== name; }
    }

    async function deliver(to, test) {
      form.inert = true;
      say(error, texts.sending, true);
      try {
        const done = await client.artifacts.send(id, { version, test, deliveries: [{ output: form.output.value, ...to }], body: body() });
        if (sends) { sends = [...done.sends, ...sends]; }
        say(error, `${done.ok ? '✓' : '✕'} ${done.sends[0].message}`, done.ok);
      }
      catch (failure) { say(error, failure.message || texts.failed); }
      form.inert = false;
      renderSends();
    }

    // --- its schedules ---

    const plans = own.querySelector('[data-part="schedules"]');
    let editing = null;    // the schedule being written, {} for a new one
    let deleting = null;
    const weekday = (day, style) => new Intl.DateTimeFormat(lang(), { weekday: style, timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, day)));   // 2024 began on a Monday
    const daysOf = (one) => (one.every === 'week' ? one.weekdays.map((day) => weekday(day, 'long')).join(', ') : one.every === 'month' ? fill(texts.scheduleOnDay, { day: one.day }) : texts.everyDay);
    const goesTo = (one) => one.deliveries.map((item) => `${labelOf(item.output)} → ${item.emails ? item.emails.join(', ') : item.name}`).join(' · ');
    // Each output with each place it may go: one box each
    const choices = known.outputs.flatMap((output) => [...ready(output).map((one) => ({ output: output.name, destination: one.id, name: one.name })), ...(toEmails(output) ? [{ output: output.name, name: texts.sendEmails }] : [])]);

    function renderPlans() {
      if (!schedules) { return; }
      if (editing) { plans.innerHTML = planFormHtml(editing); markPlanForm(); return; }
      plans.innerHTML = `<ul class="bic-chat-people wrapped" data-sends>${schedules.map((one) => {
        if (deleting === one.id) {
          return `<li data-id="${escapeHtml(one.id)}"><span>${escapeHtml(texts.confirmDeleteSchedule)}</span><span>${button('delete-plan', texts.delete, { style: 'bic-chat-danger' })} ${button('keep-plan', texts.cancel)}</span>${FAILED}</li>`;
        }
        const small = (action, name, text) => `<button type="button" class="bic-chat-icon small" data-do="${action}" title="${escapeHtml(text)}" aria-label="${escapeHtml(text)}">${icon(name, 15)}</button>`;
        return `<li data-id="${escapeHtml(one.id)}"><span><b>${escapeHtml(fill(texts.scheduleAt, { days: daysOf(one), time: one.time, timezone: one.timezone }))}</b><small>${escapeHtml(goesTo(one))}</small><small>${
          escapeHtml([fill(texts.scheduleRights, { name: one.author }), `${texts.version} ${one.version}`, one.on ? fill(texts.scheduleNext, { date: when(one.next) }) : texts.suspended].join(' · '))}</small>${
          one.last ? `<small class="${one.last.ok ? '' : 'bic-chat-dialog-error'}">${escapeHtml(`${one.last.ok ? '✓' : '✕'} ${when(one.last.at)}: ${one.last.message}`)}</small>` : ''}</span><span>${
          button('turn', one.on ? texts.suspend : texts.resume)}${small('edit-plan', 'pencil', texts.edit)}${small('ask-delete-plan', 'trash', texts.delete)}</span>${FAILED}</li>`;
      }).join('') || `<li>${escapeHtml(texts.noSchedule)}</li>`}</ul><div class="bic-chat-dialog-actions">${button('destinations', texts.destinations)}${button('add-plan', texts.addSchedule)}</div>`;
    }

    function planFormHtml(one) {
      const zone = one.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
      const zones = `bic-zones-${people}`;
      const had = (choice) => (one.deliveries || []).some((item) => item.output === choice.output && (item.emails ? !choice.destination : item.destination === choice.destination && (!item.personal || one.author === known.person)));
      const emails = Array.from(new Set((one.deliveries || []).flatMap((item) => item.emails || []))).join(', ');
      return `<form data-form="schedule">
        <label class="wide">${escapeHtml(texts.scheduleEvery)}<select name="every">${[['day', texts.everyDay], ['week', texts.everyWeek], ['month', texts.everyMonth]].map(([value, text]) => `<option value="${value}" ${one.every === value ? 'selected' : ''}>${escapeHtml(text)}</option>`).join('')}</select></label>
        <fieldset class="wide bic-chat-days" data-every="week">${[1, 2, 3, 4, 5, 6, 7].map((day) => `<label title="${escapeHtml(weekday(day, 'long'))}"><input type="checkbox" name="weekday" value="${day}" aria-label="${escapeHtml(weekday(day, 'long'))}" ${(one.weekdays?.length ? one.weekdays : [1]).includes(day) ? 'checked' : ''}><span>${escapeHtml(weekday(day, 'short'))}</span></label>`).join('')}</fieldset>
        <label class="wide" data-every="month">${escapeHtml(texts.scheduleDay)}<input name="day" type="number" min="1" max="28" value="${one.day || 1}"></label>
        <label>${escapeHtml(texts.scheduleTime)}<input name="time" type="time" required min="00:00" step="${Number(step) * 60}" value="${escapeHtml(one.time || '08:00')}"></label>
        <label>${escapeHtml(texts.scheduleZone)}<input name="timezone" required list="${zones}" autocomplete="off" value="${escapeHtml(zone)}"></label>
        <datalist id="${zones}">${(Intl.supportedValuesOf?.('timeZone') || []).map((name) => `<option value="${escapeHtml(name)}"></option>`).join('')}</datalist>
        <fieldset class="wide bic-chat-choices"><legend>${escapeHtml(texts.scheduleWhat)}</legend>${choices.map((choice, index) => `<label><input type="checkbox" name="choice" value="${index}" ${had(choice) || (choices.length === 1 && !one.id) ? 'checked' : ''}><span>${escapeHtml(`${labelOf(choice.output)} → ${choice.name}`)}</span></label>`).join('')
          || `<p class="bic-chat-dialog-note">${escapeHtml(texts.noDestination)}</p>`}</fieldset>${emailsHtml(emails)}
        <p class="bic-chat-dialog-note">${escapeHtml(texts.scheduleMine)}</p>${FAILED}
        <div class="bic-chat-dialog-actions">${button('cancel-plan', texts.cancel)}<button type="submit" class="bic-chat-primary">${escapeHtml(texts.save)}</button></div>
      </form>`;
    }

    const chosenPlans = (written) => Array.from(written.querySelectorAll('[name="choice"]:checked')).map((box) => choices[Number(box.value)]);
    function markPlanForm() {
      const written = plans.querySelector('form');
      for (const part of written.querySelectorAll('[data-every]')) { part.hidden = part.dataset.every !== written.every.value; }
      written.querySelector('[data-emails]').hidden = !chosenPlans(written).some((choice) => !choice.destination);
      written.querySelector('[type="submit"]').disabled = !chosenPlans(written).length;
    }

    // A change of the schedules; what the server refuses is said there, and what was typed is kept
    async function changePlans(part, work) {
      const place = part.querySelector('[role="alert"]');
      own.inert = true;
      say(place, '');
      try {
        await work();
        ({ schedules, time_step: step = 1 } = await client.schedules.list(id));
        editing = deleting = null;
        renderPlans();
        onSchedules(id);
      }
      catch (failure) { say(place, failure.message || texts.failed); }
      own.inert = false;
    }

    function savePlan(written) {
      const { every, day, time, timezone, emails } = written;
      const schedule = {
        ...(editing.id ? { id: editing.id } : {}), version, every: every.value, time: time.value, timezone: timezone.value.trim(),
        ...(every.value === 'week' ? { weekdays: Array.from(written.querySelectorAll('[name="weekday"]:checked')).map((box) => Number(box.value)) } : {}),
        ...(every.value === 'month' ? { day: Number(day.value) } : {}),
        deliveries: chosenPlans(written).map((choice) => ({ output: choice.output, ...(choice.destination ? { destination: choice.destination } : { emails: emailsOf(emails) }) })),
      };
      changePlans(written, () => client.schedules.save(id, schedule, { body: body() }));
    }

    // --- both ---

    // The addresses, completed by the directory of the host: after those already typed
    let asked = 0;
    own.addEventListener('input', async ({ target }) => {
      if (target.name !== 'emails' || !known.directory) { return; }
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
      if (target === form.output) { say(error, ''); render(); }
      else if (target === form.destination) { markEmails(); }
      else if (target.closest('[data-form="schedule"]')) { markPlanForm(); }
    });
    own.addEventListener('submit', (event) => {
      event.preventDefault();
      if (event.target === form) { deliver(form.destination.value === EMAILS ? { emails: emailsOf(form.emails) } : { destination: form.destination.value }, false); }
      else { savePlan(event.target); }
    });
    own.addEventListener('click', ({ target }) => {
      const { do: action, tab: name } = target.closest('button')?.dataset ?? {};
      const row = target.closest('li');
      const plan = schedules?.find((one) => one.id === row?.dataset.id);
      if (name) { show(name); }
      else if (action === 'test') { deliver({ destination: mine().id }, true); }
      else if (action === 'destinations') {
        const from = plans.hidden ? 'send' : 'schedules';
        destinations(() => send(id, title, version, from)).catch((failure) => say(error, failure.message || texts.failed));
      }
      else if (action === 'add-plan' || action === 'edit-plan') { editing = plan || {}; renderPlans(); plans.querySelector('select').focus(); }
      else if (action === 'cancel-plan') { editing = null; renderPlans(); }
      else if (action === 'ask-delete-plan' || action === 'keep-plan') { deleting = action === 'keep-plan' ? null : plan.id; renderPlans(); }
      else if (action === 'delete-plan') { changePlans(row, () => client.schedules.delete(plan.id)); }
      else if (action === 'turn') { changePlans(row, () => client.schedules.update(plan.id, { on: !plan.on }, { body: body() })); }
    });
    // The first output that has where to go
    form.output.value = (known.outputs.find((one) => ready(one).length) || known.outputs.find(toEmails) || known.outputs[0]).name;
    render();
    renderSends();
    renderPlans();
    show(tab && tabs.some(([name]) => name === tab) ? tab : tabs[0][0]);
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
    async function change(part, work) {
      const error = part.querySelector('[role="alert"]');
      own.inert = true;
      say(error, '');
      try {
        await work();
        known = await client.destinations.list();
        form = deleting = null;
        render();
      }
      catch (failure) { say(error, failure.message || texts.failed); }
      own.inert = false;
    }

    own.addEventListener('submit', (event) => {
      event.preventDefault();
      const { name, kind, url } = event.target;
      const typed = url.value.trim();
      change(event.target, () => (form.id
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
      else if (action === 'delete') { change(row, () => client.destinations.delete(one.id)); }
      else if (action === 'share') { share('destinations', one.id, one.name, () => destinations(back)).catch((failure) => say(row.querySelector('[role="alert"]'), failure.message || texts.failed)); }
      else if (action === 'test') {
        const error = row.querySelector('[role="alert"]');
        target.disabled = true;
        const done = await client.destinations.test(one.id).catch((failure) => ({ ok: false, message: failure.message || texts.failed }));
        target.disabled = false;
        say(error, `${done.ok ? '✓' : '✕'} ${done.message}`, done.ok);
      }
    });
    render();
  }

  return { share, versions, send, destinations, close: () => dialog?.close() };
}
