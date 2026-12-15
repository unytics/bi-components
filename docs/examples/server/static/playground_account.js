
// ---------------------------------------------------------------- the account: sign-in on demand
// (playground_account.js, appended to playground_ui.js by playground.py: one module)
//
// The demo stays open. What spends or sends needs an account: asking the model, Send now, Schedule, My destinations.
// Such an action calls `account.need(what)`: signed in, it goes on; otherwise a dialog signs in (an email link,
// Google, Microsoft, with the Firebase JS SDK, loaded only when the server configures it), then the action resumes.
// Each request of the user carries their ID token (`account.fetch`); the server checks it (auth.py). Without
// `data.auth` (no Firebase on the server), those actions say so, and nothing is loaded.
const EMAIL_KEY = "pg-sign-in-email";    // the address an email link was sent to, until the link is opened
const PENDING_KEY = "pg-pending";        // what to resume after a redirect (Google, Microsoft when a popup is blocked)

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
    return "Sign-in failed: try again";
  }

  // The dialog of the sign-in. `what` says why it opens; `pending` is kept for the return of a redirect
  function signIn(what, pending) {
    const providers = config.providers || [];
    return openDialog(`<h2 id="pg-form-title">Sign in to ${escapeHtml(what)}</h2>
      <p>The demo stays open without an account. Signing in lets you ask the model, and send dashboards to yourself: to your address, or to your own Slack, Teams or Google Chat.</p>
      <div class="pg-sign-in">
        ${providers.includes("google") ? '<button type="button" class="pg-secondary" data-provider="google">Continue with Google</button>' : ""}
        ${providers.includes("microsoft") ? '<button type="button" class="pg-secondary" data-provider="microsoft">Continue with Microsoft</button>' : ""}
        ${providers.includes("email") ? `<label class="pg-field">Or get a sign-in link by email<input type="email" name="email" autocomplete="email" placeholder="you@company.com"></label>
        <button type="button" class="pg-primary" data-provider="email">Email me a link</button>` : ""}
      </div>
      <p class="pg-hint">Your address is used to sign you in and to send you what you ask for, nothing else.</p>
      <p class="pg-result" role="status" aria-live="polite"></p>
      <div class="pg-dialog-actions"><button type="button" class="pg-secondary" data-close>Cancel</button></div>`,
    (dialog, close) => {
      const result = dialog.querySelector(".pg-result");
      const say = (text, level = "") => { result.dataset.level = level; result.textContent = text; };
      dialog.querySelectorAll("[data-provider]").forEach((button) => button.addEventListener("click", async () => {
        const { sdk, auth } = await load();
        const provider = button.dataset.provider;
        try {
          if (provider === "email") {
            const email = dialog.querySelector("input[name=email]").value.trim();
            if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { say("✕ An email address, please", "error"); return; }
            button.disabled = true;
            await sdk.sendSignInLinkToEmail(auth, email, { url: window.location.href.split("#")[0], handleCodeInApp: true });
            window.localStorage.setItem(EMAIL_KEY, email);
            say(`A sign-in link was sent to ${email}. Open it in this browser.`);
            return;
          }
          const chosen = provider === "google" ? new sdk.GoogleAuthProvider() : new sdk.OAuthProvider("microsoft.com");
          try {
            await sdk.signInWithPopup(auth, chosen);
            close(true);
          }
          catch (error) {
            if (!String(error?.code || "").includes("popup-blocked")) { throw error; }
            window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending || null));
            await sdk.signInWithRedirect(auth, chosen);
          }
        }
        catch (error) {
          button.disabled = false;
          say(`✕ ${signInError(error)}`, "error");
        }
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

// « My destinations »: the webhooks of the user. The server keeps them encrypted; the page sees a name, a channel and
// the address masked. Add, test (a sample card), delete.
const WEBHOOK_EXAMPLES = {
  slack: "https://hooks.slack.com/services/…",
  teams: "https://….environment.api.powerplatform.com/powerautomate/…",
  google_chat: "https://chat.googleapis.com/v1/spaces/…/messages?key=…&token=…",
};
const CHANNEL_NAMES = { slack: "Slack", teams: "Teams", google_chat: "Google Chat" };

function openDestinations(account, openDialog) {
  const list = () => (account.state.me?.destinations || []).map((item) => `<li class="pg-destination">
      <span><b>${escapeHtml(item.name)}</b><small>${escapeHtml(item.channel)} · ${escapeHtml(item.off || item.address || "")}</small></span>
      ${item.kind === "email" ? "" : `<button type="button" class="pg-secondary" data-test="${escapeHtml(item.id)}">Test</button>
      <button type="button" class="pg-secondary" data-delete="${escapeHtml(item.id)}">Delete</button>`}</li>`).join("");
  return openDialog(`<h2 id="pg-form-title">My destinations</h2>
    <p>Where Send now and the schedules may send: your own address, and the webhooks of your own channels. The server keeps their address encrypted and never shows it again.</p>
    <ul class="pg-destinations" data-list>${list()}</ul>
    <fieldset class="pg-choices"><legend>Add a webhook</legend>
      <label class="pg-field">Name<input name="name" maxlength="60" autocomplete="off" placeholder="Sales channel"></label>
      <label class="pg-field">Channel<select name="kind">${Object.entries(CHANNEL_NAMES).map(([kind, label]) => `<option value="${kind}">${label}</option>`).join("")}</select></label>
      <label class="pg-field">Webhook address<input type="url" name="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(WEBHOOK_EXAMPLES.slack)}"></label>
    </fieldset>
    <p class="pg-hint">Slack: hooks.slack.com. Teams: a workflow of Power Automate or Logic Apps. Google Chat: chat.googleapis.com.</p>
    <p class="pg-result" role="status" aria-live="polite"></p>
    <div class="pg-dialog-actions"><button type="button" class="pg-secondary" data-close>Close</button><button type="button" class="pg-primary" data-add>Add</button></div>`,
  (dialog) => {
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
