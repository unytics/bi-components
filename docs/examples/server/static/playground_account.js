
// ---------------------------------------------------------------- the account: sign-in on demand
// (playground_account.js, appended to playground_ui.js by playground.py: one module)
//
// The demo stays open. What spends or sends needs an account: asking the model, Send now, Schedule, adding destinations.
// Such an action calls `account.need(what)`: signed in, it goes on; otherwise a dialog signs in (an email link,
// Google, GitHub, with the Firebase JS SDK, loaded only when the server configures it), then the action resumes.
// Each request of the user carries their ID token (`account.fetch`); the server checks it (auth.py). Without
// `data.auth` (no Firebase on the server), those actions say so, and nothing is loaded.
const EMAIL_KEY = "pg-sign-in-email";    // the address an email link was sent to, until the link is opened
const PENDING_KEY = "pg-pending";        // what to resume after a redirect (Google, GitHub when a popup is blocked)
// The marks of the providers, as they publish them: Google's in its four colours, GitHub's in the colour of the text
const GOOGLE_MARK = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
const GITHUB_MARK = '<svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>';

// The privacy policy of the playground: in French for a French browser (both links come from playground.py)
function privacyUrl(links) {
  return (navigator.language || "").toLowerCase().startsWith("fr") && links.privacy_fr || links.privacy;
}

function createAccount({ data, api, openDialog, toast, onChange }) {
  const config = data.auth || null;
  const state = { user: null, me: null, ready: !config };
  let firebase = null;
  let resumeAfter = null;
  let isReady;
  const ready = new Promise((resolve) => { isReady = resolve; });  // once the SDK knows who is signed in
  if (!config) { isReady(); }

  function load() {
    if (!config) { return Promise.resolve(null); }
    firebase ||= Promise.all([import(`${config.sdk}/firebase-app.js`), import(`${config.sdk}/firebase-auth.js`)]).then(([app, sdk]) => {
      const auth = sdk.getAuth(app.initializeApp({ apiKey: config.apiKey, authDomain: config.authDomain, projectId: config.projectId }));
      return { sdk, auth };
    });
    return firebase;
  }

  async function token() {
    const loaded = await load();
    return loaded?.auth.currentUser ? loaded.auth.currentUser.getIdToken() : null;
  }

  // A request of the user: their ID token in Authorization. The server's refusal is given back as an Error with its words.
  // `read(response)` reads an answer that is not JSON (the stream of api/ask)
  async function request(path, { read, ...options } = {}) {
    const bearer = await token().catch(() => null);
    const response = await fetch(`${api}/${path}`, {
      ...options,
      headers: { ...(options.body ? { "content-type": "application/json" } : {}), ...options.headers, ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
    });
    if (!response.ok) {
      const detail = (await response.json().catch(() => ({}))).detail;
      const error = new Error(typeof detail === "string" ? detail : `The server refused (HTTP ${response.status})`);
      error.status = response.status;
      throw error;
    }
    return read ? read(response) : response.json();
  }

  async function refresh() {
    state.me = state.user ? await request("me").catch(() => null) : null;
    onChange?.(state);
    return state.me;
  }

  // On load: the session the SDK kept, an email link being opened, or the return of a redirect
  async function start() {
    if (!config) { return; }
    let loaded;
    try { loaded = await load(); }
    catch { state.ready = true; isReady(); toast("Sign-in could not be loaded: try again later"); return; }
    const { sdk, auth } = loaded;
    if (sdk.isSignInWithEmailLink(auth, window.location.href)) {
      const email = window.localStorage.getItem(EMAIL_KEY) || window.prompt("Your email address, to finish signing in");
      const url = new URL(window.location.href);
      for (const name of ["apiKey", "oobCode", "mode", "lang", "continueUrl"]) { url.searchParams.delete(name); }
      try {
        if (email) { await sdk.signInWithEmailLink(auth, email, window.location.href); }
        window.localStorage.removeItem(EMAIL_KEY);
      }
      catch { toast("This sign-in link has expired or was used: ask for a new one"); }
      window.history.replaceState(null, "", url.pathname + url.search);
    }
    await sdk.getRedirectResult(auth).catch((error) => toast(signInError(error)));
    sdk.onAuthStateChanged(auth, async (user) => {
      state.user = user;
      state.ready = true;
      await refresh();
      isReady();
      if (user && resumeAfter) { const resume = resumeAfter; resumeAfter = null; resume(); }
      if (user && window.sessionStorage.getItem(PENDING_KEY)) {
        const pending = JSON.parse(window.sessionStorage.getItem(PENDING_KEY) || "null");
        window.sessionStorage.removeItem(PENDING_KEY);
        onChange?.(state, pending);
      }
    });
  }

  function signInError(error) {
    const code = String(error?.code || "");
    if (code.includes("popup-closed") || code.includes("cancelled-popup")) { return "Sign-in cancelled"; }
    if (code.includes("account-exists-with-different-credential")) { return "This address already signs in another way: use that one"; }
    if (code.includes("unauthorized-domain")) { return "Sign-in is not allowed from this address of the playground"; }
    if (code.includes("operation-not-allowed")) { return "This way to sign in is not enabled on this server"; }
    if (code.includes("invalid-email")) { return "Enter a valid email address"; }
    if (code.includes("too-many-requests") || code.includes("quota-exceeded")) { return "Too many attempts: try again in a few minutes"; }
    return "Sign-in failed: try again";
  }

  // The dialog of the sign-in. `what` says why it opens; `pending` is kept for the return of a redirect. Google and
  // GitHub (popup, a redirect when the popup is blocked), or a link by email: the dialog then says to check the inbox
  function signIn(what, pending) {
    const providers = config.providers || [];
    const title = what === "ask the model" ? "Sign in to ask the model" : "Sign in";
    const social = [
      providers.includes("google") ? `<button type="button" class="pg-provider" data-provider="google">${GOOGLE_MARK}<span>Continue with Google</span></button>` : "",
      providers.includes("github") ? `<button type="button" class="pg-provider" data-provider="github">${GITHUB_MARK}<span>Continue with GitHub</span></button>` : "",
    ].join("");
    const email = providers.includes("email") ? `<form class="pg-email" novalidate>
        <label class="pg-visually-hidden" for="pg-sign-in-email">Email</label>
        <input id="pg-sign-in-email" type="email" name="email" autocomplete="email" inputmode="email" placeholder="Enter your email" required aria-describedby="pg-sign-in-error">
        <p class="pg-error" id="pg-sign-in-error" role="alert"></p>
        <button type="submit" class="pg-primary pg-wide-button">Continue with email</button>
      </form>` : "";
    return openDialog(`<div class="pg-sign-in" data-step="choose">
        <h2 id="pg-form-title">${escapeHtml(title)}</h2>
        <p class="pg-lead">Ask the model and send dashboards to yourself. Reading needs no account.</p>
        ${social ? `<div class="pg-providers">${social}</div>` : ""}
        ${social && email ? '<div class="pg-or" role="separator"><span>or</span></div>' : ""}
        ${email}
        <p class="pg-error" data-social-error role="alert"></p>
        <p class="pg-fine">By continuing, you agree that your address is used to sign you in and send you what you ask for, nothing else. <a href="${escapeHtml(privacyUrl(data.links))}" target="_blank" rel="noopener">Privacy</a></p>
      </div>
      <div class="pg-sign-in" data-step="sent" hidden>
        <h2 id="pg-sent-title">Check your inbox</h2>
        <p class="pg-lead">We sent a link to <b data-address></b>. Open it in this browser to finish signing in.</p>
        <div class="pg-providers">
          <button type="button" class="pg-provider" data-resend><span>Resend</span></button>
          <button type="button" class="pg-provider" data-another><span>Use another address</span></button>
        </div>
        <p class="pg-error" data-resend-error role="alert"></p>
      </div>`,
    (dialog, close) => {
      dialog.classList.add("pg-sign-in-dialog");
      const steps = { choose: dialog.querySelector('[data-step="choose"]'), sent: dialog.querySelector('[data-step="sent"]') };
      const input = dialog.querySelector("#pg-sign-in-email");
      const say = (element, text) => { element.textContent = text; };
      const emailError = dialog.querySelector("#pg-sign-in-error");
      const socialError = dialog.querySelector("[data-social-error]");
      const resendError = dialog.querySelector("[data-resend-error]");
      const resend = dialog.querySelector("[data-resend]");
      let address = "";
      let cooldown = null;
      const show = (step) => {
        steps.choose.hidden = step !== "choose";
        steps.sent.hidden = step !== "sent";
        dialog.setAttribute("aria-labelledby", step === "sent" ? "pg-sent-title" : "pg-form-title");
        (step === "sent" ? resend : input || dialog.querySelector(".pg-provider"))?.focus();
      };
      const wait = (seconds) => {
        clearInterval(cooldown);
        let left = seconds;
        const tick = () => {
          resend.disabled = left > 0;
          resend.firstElementChild.textContent = left > 0 ? `Resend in ${left} s` : "Resend";
          if (left-- <= 0) { clearInterval(cooldown); }
        };
        tick();
        cooldown = setInterval(tick, 1000);
      };
      const send = async (to) => {
        const { sdk, auth } = await load();
        await sdk.sendSignInLinkToEmail(auth, to, { url: window.location.href.split("#")[0], handleCodeInApp: true });
        window.localStorage.setItem(EMAIL_KEY, to);
      };
      dialog.querySelector(".pg-email")?.addEventListener("submit", async (event) => {
        event.preventDefault();
        const button = event.currentTarget.querySelector("button[type=submit]");
        const to = input.value.trim();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
          say(emailError, "Enter a valid email address");
          input.setAttribute("aria-invalid", "true");
          input.focus();
          return;
        }
        input.removeAttribute("aria-invalid");
        say(emailError, "");
        button.disabled = true;
        button.textContent = "Sending…";
        try {
          await send(to);
          address = to;
          dialog.querySelector("[data-address]").textContent = to;  // text, never HTML
          show("sent");
          wait(30);
        }
        catch (error) { say(emailError, signInError(error)); }
        button.disabled = false;
        button.textContent = "Continue with email";
      });
      input?.addEventListener("input", () => { input.removeAttribute("aria-invalid"); say(emailError, ""); });
      resend.addEventListener("click", async () => {
        resend.disabled = true;
        say(resendError, "");
        try { await send(address); wait(30); }
        catch (error) { say(resendError, signInError(error)); wait(0); }
      });
      dialog.querySelector("[data-another]").addEventListener("click", () => {
        clearInterval(cooldown);
        say(resendError, "");
        show("choose");
        input.select();
      });
      dialog.querySelectorAll("[data-provider]").forEach((button) => button.addEventListener("click", async () => {
        say(socialError, "");
        button.disabled = true;
        try {
          const { sdk, auth } = await load();
          const chosen = button.dataset.provider === "google" ? new sdk.GoogleAuthProvider() : new sdk.GithubAuthProvider();
          try {
            await sdk.signInWithPopup(auth, chosen);
            close(true);
            return;
          }
          catch (error) {
            if (!String(error?.code || "").includes("popup-blocked")) { throw error; }
            window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending || null));
            await sdk.signInWithRedirect(auth, chosen);
          }
        }
        catch (error) { say(socialError, signInError(error)); }
        button.disabled = false;
      }));
    }, () => false);
  }

  // Before an action that needs an account: true when signed in; otherwise the dialog, and `resume` once signed in
  async function need(what, resume, pending) {
    if (!config) {
      toast("Sign-in is not configured on this server: this demo cannot send or ask a model");
      return false;
    }
    if (state.user) { return true; }
    resumeAfter = resume || null;
    // Signed in by a popup: onAuthStateChanged resumes the action. Cancelled: nothing to resume
    if (await signIn(what, pending) !== true) { resumeAfter = null; }
    return false;
  }

  async function signOut() {
    const loaded = await load();
    if (loaded) { await loaded.sdk.signOut(loaded.auth); }
    state.user = null;
    state.me = null;
    onChange?.(state);
  }

  return { state, start, ready, need, request, refresh, signOut, get configured() { return Boolean(config); } };
}

// The Destinations dialog: `container` is its body (under its title); `docs` the address of the documentation. Signed out, a button
// signs in (`signIn`). A row per destination (its channel's mark, its name, the channel and the last 4 characters of
// its address), Test and Delete on the row; the add form is folded behind « Add a destination »
const CHANNEL_MARKS = {
  email: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>',
  slack: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="9" y="2" width="4" height="10" rx="2" fill="#36C5F0"/><rect x="12" y="9" width="10" height="4" rx="2" fill="#2EB67D"/><rect x="11" y="12" width="4" height="10" rx="2" fill="#ECB22E"/><rect x="2" y="11" width="10" height="4" rx="2" fill="#E01E5A"/></svg>',
  teams: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="2" y="4" width="16" height="16" rx="3" fill="#5059C9"/><path d="M6 8.5h8M10 8.5v8" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><circle cx="19.5" cy="7" r="2.5" fill="#7B83EB"/></svg>',
  google_chat: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-9l-5 4v-4H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" fill="#00AC47"/><path d="M7 8.5h10M7 12.5h6" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>',
};
const CHANNEL_NAMES = { slack: "Slack", teams: "Teams", google_chat: "Google Chat" };
// A webhook of each channel: the hosts the server accepts (bi_components.channels), what its address looks like,
// where to get one, and the guide
const WEBHOOKS = {
  slack: { hosts: ["hooks.slack.com"], example: "https://hooks.slack.com/services/…", guide: "outputs-slack/#the-quick-way-a-webhook",
    how: "An incoming webhook of a Slack app, to a channel of yours (a private one is fine)." },
  teams: { hosts: [".environment.api.powerplatform.com", ".logic.azure.com"], example: "https://….environment.api.powerplatform.com/powerautomate/…", guide: "outputs-teams/#the-quick-way-a-workflow",
    how: "In Teams, Workflows: « Post to a chat when a webhook request is received ». Chat with Flow bot sends it to you." },
  google_chat: { hosts: ["chat.googleapis.com"], example: "https://chat.googleapis.com/v1/spaces/…/messages?key=…", guide: "outputs-google-chat/#the-quick-way-a-webhook",
    how: "In a Google Chat space: Apps & integrations, Webhooks, Add." },
};
const looksLike = (kind, value) => {
  try {
    const url = new URL(value.trim());
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && WEBHOOKS[kind].hosts.some((allowed) => allowed.startsWith(".") ? host.endsWith(allowed) : host === allowed);
  }
  catch { return false; }
};

function renderDestinations(container, account, docs, signIn) {
  if (!account.state.user) {
    container.innerHTML = `${account.configured ? '<button type="button" class="pg-primary pg-inline-button" data-sign-in>Sign in to add destinations</button>' : '<p class="pg-section-lead">Sign-in is not configured on this server.</p>'}`;
    container.querySelector("[data-sign-in]")?.addEventListener("click", signIn);
    return;
  }
  let highlight = null;
  const destinations = () => account.state.me?.destinations || [];
  const row = (item) => {
    const email = item.kind === "email";
    const detail = item.off || (email ? item.address : `${CHANNEL_NAMES[item.kind] || item.channel} · ••••${(item.address || "").slice(-4)}`);
    return `<li class="pg-dest${item.id === highlight ? " pg-dest-new" : ""}" data-id="${escapeHtml(item.id)}">
      <span class="pg-dest-mark">${CHANNEL_MARKS[item.kind] || CHANNEL_MARKS.email}</span>
      <span class="pg-dest-text"><b>${escapeHtml(item.name)}</b><small>${escapeHtml(detail || "")}</small></span>
      ${email ? '<span class="pg-chip">Always available</span>' : `<span class="pg-dest-actions">
        <button type="button" class="pg-quiet" data-test aria-label="Test ${escapeHtml(item.name)}">Test</button>
        <button type="button" class="pg-icon-btn pg-trash" data-delete aria-label="Delete ${escapeHtml(item.name)}">${icon("trash", 18)}</button></span>
      <span class="pg-dest-confirm" hidden><span>Delete ${escapeHtml(item.name)}?</span>
        <button type="button" class="pg-quiet" data-cancel-delete>Cancel</button><button type="button" class="pg-quiet pg-danger" data-confirm-delete>Delete</button></span>`}
      <p class="pg-dest-status" role="status" aria-live="polite"></p></li>`;
  };
  const draw = () => {
    const items = destinations();
    container.querySelector("[data-list]").innerHTML = items.map(row).join("");
    container.querySelector("[data-empty]").hidden = items.some((item) => item.kind !== "email");
    highlight = null;
  };
  container.innerHTML = `<ul class="pg-dests" data-list></ul>
    <p class="pg-empty" data-empty hidden>No webhook yet. Add Slack, Teams or Google Chat to get dashboards there too.</p>
    <button type="button" class="pg-secondary pg-inline-button" data-open-add data-focus>${icon("plus", 16, 2)}Add a destination</button>
    <form class="pg-add-dest" data-add-form hidden novalidate>
      <h4 id="pg-add-title">Add a destination</h4>
      <div class="pg-segmented pg-channels" role="radiogroup" aria-label="Channel">${Object.entries(CHANNEL_NAMES).map(([kind, label], index) =>
        `<label><input type="radio" name="kind" value="${kind}"${index === 0 ? " checked" : ""}><span>${CHANNEL_MARKS[kind]}${label}</span></label>`).join("")}</div>
      <label class="pg-field" for="pg-webhook-url">Webhook URL</label>
      <input id="pg-webhook-url" type="url" name="url" inputmode="url" autocomplete="off" spellcheck="false" aria-describedby="pg-webhook-how pg-webhook-error">
      <p class="pg-field-error" id="pg-webhook-error" role="alert"></p>
      <p class="pg-field-hint" id="pg-webhook-how"><span data-how></span> <a data-guide target="_blank" rel="noopener">How to get this URL</a></p>
      <label class="pg-field" for="pg-webhook-name">Name <span class="pg-optional">optional</span></label>
      <input id="pg-webhook-name" name="name" maxlength="60" autocomplete="off">
      <div class="pg-add-actions"><button type="button" class="pg-secondary" data-cancel-add>Cancel</button><button type="submit" class="pg-primary" data-add disabled>Add</button></div>
    </form>`;
  draw();
  const form = container.querySelector("[data-add-form]");
  const open = container.querySelector("[data-open-add]");
  const url = form.querySelector("[name=url]");
  const name = form.querySelector("[name=name]");
  const error = form.querySelector("#pg-webhook-error");
  const kind = () => form.querySelector("[name=kind]:checked").value;
  let defaultName = "";
  const channel = () => {
    const hook = WEBHOOKS[kind()];
    url.placeholder = hook.example;
    form.querySelector("[data-how]").textContent = hook.how;
    form.querySelector("[data-guide]").href = `${docs}guides/${hook.guide}`;
    if (!name.value || name.value === defaultName) { name.value = defaultName = `My ${CHANNEL_NAMES[kind()]}`; }
    check();
  };
  const check = () => {
    const ok = looksLike(kind(), url.value);
    form.querySelector("[data-add]").disabled = !ok;
    // Said once the address is complete enough to judge: not at the first character
    const say = url.value.trim().length > 12 && !ok ? `Not a ${CHANNEL_NAMES[kind()]} webhook URL (${WEBHOOKS[kind()].example.replace("https://", "").split("/")[0].replace("…", "*")})` : "";
    error.textContent = say;
    url.toggleAttribute("aria-invalid", Boolean(say));
  };
  const fold = (folded) => {
    form.hidden = folded;
    open.hidden = !folded;
    if (folded) { form.reset(); defaultName = ""; error.textContent = ""; url.removeAttribute("aria-invalid"); open.focus(); }
    else { channel(); url.focus(); }
  };
  open.addEventListener("click", () => fold(false));
  form.querySelector("[data-cancel-add]").addEventListener("click", () => fold(true));
  form.addEventListener("change", (event) => { if (event.target.name === "kind") { channel(); } });
  url.addEventListener("input", check);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("[data-add]");
    if (button.disabled) { return; }
    button.disabled = true;
    button.textContent = "Adding…";
    try {
      const added = await account.request("me/destinations", { method: "POST", body: JSON.stringify({ name: name.value.trim() || `My ${CHANNEL_NAMES[kind()]}`, kind: kind(), url: url.value.trim() }) });
      account.state.me = { ...account.state.me, destinations: added.destinations };
      highlight = added.destination.id;
      fold(true);
      draw();
    }
    catch (failure) { error.textContent = failure.message; url.setAttribute("aria-invalid", "true"); button.disabled = false; }
    button.textContent = "Add";
  });
  container.querySelector("[data-list]").addEventListener("click", async (event) => {
    const item = event.target.closest(".pg-dest");
    const button = event.target.closest("button");
    if (!item || !button) { return; }
    const id = item.dataset.id;
    const status = item.querySelector(".pg-dest-status");
    const confirm = item.querySelector(".pg-dest-confirm");
    const actions = item.querySelector(".pg-dest-actions");
    const tell = (text, level = "") => { status.dataset.level = level; status.textContent = text; };
    if (button.hasAttribute("data-delete")) {
      actions.hidden = true;
      confirm.hidden = false;
      confirm.querySelector("[data-cancel-delete]").focus();
      return;
    }
    if (button.hasAttribute("data-cancel-delete")) {
      confirm.hidden = true;
      actions.hidden = false;
      actions.querySelector("[data-delete]").focus();
      return;
    }
    button.disabled = true;
    try {
      if (button.hasAttribute("data-test")) {
        tell("Sending a sample card…");
        const sent = await account.request(`me/destinations/${encodeURIComponent(id)}/test`, { method: "POST" });
        tell(sent.ok ? "Sent ✓" : `✕ ${sent.message}`, sent.ok ? "ok" : "error");
      }
      else if (button.hasAttribute("data-confirm-delete")) {
        const left = await account.request(`me/destinations/${encodeURIComponent(id)}`, { method: "DELETE" });
        account.state.me = { ...account.state.me, destinations: left.destinations };
        draw();
        open.focus();
        return;
      }
    }
    catch (failure) { tell(`✕ ${failure.message}`, "error"); }
    button.disabled = false;
  });
}

// The Admin view, for the addresses of settings.yaml: the sends and the questions to the model, read only
async function openAdmin(account, openDialog, toast) {
  let report;
  try { report = await account.request("admin"); }
  catch (error) { toast(error.message); return; }
  const rows = (items, columns) => items.length
    ? `<table class="pg-admin-table"><thead><tr>${columns.map(([label]) => `<th>${label}</th>`).join("")}</tr></thead><tbody>${items.map((item) =>
      `<tr>${columns.map(([, value]) => `<td>${escapeHtml(String(value(item) ?? ""))}</td>`).join("")}</tr>`).join("")}</tbody></table>`
    : "<p class=\"pg-hint\">None yet.</p>";
  const today = report.today;
  await openDialog(`<h2 id="pg-form-title">Admin</h2>
    <p>Today (${escapeHtml(today.day)}, UTC): ${today.questions} questions to the model, $${today.spent_usd} spent of $${escapeHtml(String(report.limits.daily_spend_usd || "∞"))}, ${today.sends} sends.</p>
    <h3>Sends</h3>
    ${rows(report.sends, [["When", (item) => item.at], ["Who", (item) => item.user], ["What", (item) => `${item.title || item.artifact || ""} · ${item.output}`],
      ["To", (item) => `${item.destination}${item.scheduled ? " (schedule)" : ""}`], ["Result", (item) => `${item.ok ? "ok" : "error"}: ${item.message}`]])}
    <h3>Model</h3>
    ${rows(report.questions, [["When", (item) => item.at], ["Who", (item) => item.user], ["Calls", (item) => item.calls], ["Cost (USD)", (item) => item.cost_usd], ["Result", (item) => (item.ok ? "ok" : "error")]])}
    <div class="pg-dialog-actions"><button type="button" class="pg-secondary" data-close>Close</button></div>`, (dialog) => dialog.classList.add("pg-wide"));
}
