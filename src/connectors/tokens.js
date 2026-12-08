// The token of a connector that calls an engine from the browser with the viewer's credentials: <source-cube>
// (cube.js) and <source-supabase> (supabase.js). Nothing here checks a token: the engine does.

// A token from token-url is fetched again this long before it expires
const TOKEN_MARGIN_S = 60;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// The claims of a JSON Web Token, unchecked: only to know when it expires.
export function tokenClaims(token) {
  try {
    const body = String(token).replace(/^Bearer\s+/i, '').split('.')[1];
    const text = atob(body.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(body.length / 4) * 4, '='));
    const claims = JSON.parse(text);
    return isObject(claims) ? claims : {};
  }
  catch {
    return {};
  }
}

// A token from your backend: GET `url` answers `{ "token": "..." }` (or `access_token`, or the token as text).
// Kept until a minute before it expires (its `exp`, or `expires_in` seconds of the answer), and fetched again
// when the engine refuses it. `name`: the engine, in the messages.
export function tokenFetcher(url, { fetch: fetchFn = globalThis.fetch?.bind(globalThis), credentials = 'same-origin', now = () => Date.now() / 1000, base, name = 'the engine' } = {}) {
  let kept = null;  // { token, expires }
  let pending = null;
  return async ({ refresh = false } = {}) => {
    if (!refresh && kept && (kept.expires === null || kept.expires - TOKEN_MARGIN_S > now())) {
      return kept.token;
    }
    pending ||= (async () => {
      const response = await fetchFn(new URL(url, base || globalThis.document?.baseURI).href, { headers: { accept: 'application/json' }, credentials });
      if (!response.ok) {
        throw new Error(`No token for ${name}: ${url} answered ${response.status}`);
      }
      const text = (await response.text()).trim();
      let token = text;
      let expiresIn = null;
      try {
        const body = JSON.parse(text);
        token = typeof body === 'string' ? body : body?.token ?? body?.access_token;
        expiresIn = typeof body?.expires_in === 'number' ? body.expires_in : null;
      }
      catch {
        // the token as text
      }
      if (typeof token !== 'string' || !token) {
        throw new Error(`No token for ${name}: ${url} gave no "token"`);
      }
      const { exp } = tokenClaims(token);
      kept = { token, expires: typeof exp === 'number' ? exp : expiresIn !== null ? now() + expiresIn : null };
      return token;
    })().finally(() => {
      pending = null;
    });
    return pending;
  };
}
