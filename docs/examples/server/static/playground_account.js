
// ---------------------------------------------------------------- the account: sign-in on demand
// (playground_account.js, appended to playground_ui.js by playground.py: one module)
//
// The demo stays open. What spends or sends needs an account: asking the model, Send now, Schedule, the destinations of Settings.
// Such an action calls `account.need(what)`: signed in, it goes on; otherwise a dialog signs in (an email link,
// Google, GitHub, with the Firebase JS SDK, loaded only when the server configures it), then the action resumes.
// Each request of the user carries their ID token (`account.fetch`); the server checks it (auth.py). Without
// `data.auth` (no Firebase on the server), those actions say so, and nothing is loaded.
const EMAIL_KEY = "pg-sign-in-email";    // the address an email link was sent to, until the link is opened
const PENDING_KEY = "pg-pending";        // what to resume after a redirect (Google, GitHub when a popup is blocked)
// The marks of the providers, as they publish them: Google's in its four colours, GitHub's in the colour of the text
const GOOGLE_MARK = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
const GITHUB_MARK = '<svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>';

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

  // A request of the user: their ID token in Authorization. The server's refusal is given back as an Error with its words
  async function request(path, options = {}) {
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
    return response.json();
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
        <p class="pg-fine">By continuing, you agree that your address is used to sign you in and send you what you ask for, nothing else.</p>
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

// The destinations of the user (Settings › Destinations): their address and their webhooks. The server keeps them encrypted; the page sees a name, a channel and
// the address masked. Add, test (a sample card), delete.
const WEBHOOK_EXAMPLES = {
  slack: "https://hooks.slack.com/services/…",
  teams: "https://….environment.api.powerplatform.com/powerautomate/…",
  google_chat: "https://chat.googleapis.com/v1/spaces/…/messages?key=…&token=…",
};
const CHANNEL_NAMES = { slack: "Slack", teams: "Teams", google_chat: "Google Chat" };

// Settings › Destinations: `container` is its tab. Signed out, a button signs in (`signIn`)
function renderDestinations(container, account, signIn) {
  if (!account.state.user) {
    container.innerHTML = `<p class="pg-hint">Where Send now and the schedules send: your address and your own webhooks.</p>
      ${account.configured ? '<button type="button" class="pg-primary pg-inline-button" data-sign-in>Sign in to add destinations</button>' : '<p class="pg-hint">Sign-in is not configured on this server.</p>'}`;
    container.querySelector("[data-sign-in]")?.addEventListener("click", signIn);
    return;
  }
  const list = () => (account.state.me?.destinations || []).map((item) => `<li class="pg-destination">
      <span><b>${escapeHtml(item.name)}</b><small>${escapeHtml(item.channel)} · ${escapeHtml(item.off || item.address || "")}</small></span>
      ${item.kind === "email" ? "" : `<button type="button" class="pg-secondary" data-test="${escapeHtml(item.id)}" aria-label="Test ${escapeHtml(item.name)}">Test</button>
      <button type="button" class="pg-secondary" data-delete="${escapeHtml(item.id)}" aria-label="Delete ${escapeHtml(item.name)}">Delete</button>`}</li>`).join("");
  container.innerHTML = `<p class="pg-hint">Where Send now and the schedules send. Webhook addresses are kept encrypted and never shown again.</p>
    <ul class="pg-destinations" data-list>${list()}</ul>
    <fieldset class="pg-settings-group"><legend>Add a webhook</legend>
      <label class="pg-field">Name<input name="name" maxlength="60" autocomplete="off" placeholder="Sales channel"></label>
      <label class="pg-field">Channel<select name="kind">${Object.entries(CHANNEL_NAMES).map(([kind, label]) => `<option value="${kind}">${label}</option>`).join("")}</select></label>
      <label class="pg-field">Webhook address<input type="url" name="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(WEBHOOK_EXAMPLES.slack)}"></label>
      <p class="pg-hint">Slack: hooks.slack.com. Teams: a Power Automate workflow. Google Chat: chat.googleapis.com.</p>
      <div class="pg-add-actions"><button type="button" class="pg-primary" data-add>Add</button></div>
    </fieldset>
    <p class="pg-result" role="status" aria-live="polite"></p>`;
  const dialog = container;
  {
    const result = dialog.querySelector(".pg-result");
    const say = (text, level = "") => { result.dataset.level = level; result.textContent = text; };
    const kind = dialog.querySelector("select[name=kind]");
    const url = dialog.querySelector("input[name=url]");
    kind.addEventListener("change", () => { url.placeholder = WEBHOOK_EXAMPLES[kind.value]; });
    const update = (destinations) => {
      account.state.me = { ...account.state.me, destinations };
      dialog.querySelector("[data-list]").innerHTML = list();
    };
    dialog.querySelector("[data-add]").addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const name = dialog.querySelector("input[name=name]");
        const added = await account.request("me/destinations", { method: "POST", body: JSON.stringify({ name: name.value.trim(), kind: kind.value, url: url.value.trim() }) });
        update(added.destinations);
        name.value = "";
        url.value = "";
        say(`✓ ${added.destination.name} added: Test sends it a sample card`, "ok");
      }
      catch (error) { say(`✕ ${error.message}`, "error"); }
      button.disabled = false;
    });
    dialog.querySelector("[data-list]").addEventListener("click", async (event) => {
      const test = event.target.closest("[data-test]");
      const remove = event.target.closest("[data-delete]");
      if (!test && !remove) { return; }
      const button = test || remove;
      button.disabled = true;
      try {
        if (test) {
          const sent = await account.request(`me/destinations/${encodeURIComponent(test.dataset.test)}/test`, { method: "POST" });
          say(`${sent.ok ? "✓" : "✕"} ${sent.message}`, sent.ok ? "ok" : "error");
        }
        else {
          update((await account.request(`me/destinations/${encodeURIComponent(remove.dataset.delete)}`, { method: "DELETE" })).destinations);
          say("Deleted");
        }
      }
      catch (error) { say(`✕ ${error.message}`, "error"); }
      button.disabled = false;
    });
  }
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
