// The addresses of the chat kit (createChat with `history`): one per resource, under the `base` the app is served at,
// so that a reload, Back and Forward show what was on screen.
//
//   new                                            an empty conversation
//   chat/<id>                                      a conversation
//   chat/<id>?artifact=<id>[&version=<n>]          the artifact of its panel (`version`: not the latest)
//   artifact/<id>[?version=<n>]                    an artifact alone, full width, outside the thread
//   skill/<id>                                     a skill, to read
//
// The values of the view of the dashboard shown (`v.<name>=<value>`, src/url_state.js) follow the artifact. Any other
// address under `base` is a page of the host (`onRoute`). Pure: no DOM, it runs in Node.
//
// The rule of the history: a new entry (push) when the page changes, the same entry (replace) when the state of the
// same page changes (another artifact or version in the panel of the same conversation, a value of its view).
import { decodeState, encodeState } from './url_state.js';

const PAGES = ['new', 'chat', 'artifact', 'skill'];
const MAX_ID = 128;

// The base of the addresses: a path from the root of the site, with a slash at its end ('/', '/chat/'). Raises a
// TypeError, which says what to give, for anything else.
export function checkBase(base) {
  if (typeof base !== 'string' || !base.startsWith('/') || base.startsWith('//') || /[?#\s]/.test(base)) {
    throw new TypeError(`createChat: history.base is the path the page is served at, from the root of the site ('/', '/chat/'), not ${JSON.stringify(base)?.slice(0, 80)}. create_chat_app gives it in GET api/settings (history: {base}); history: false writes no address.`);
  }
  return base.endsWith('/') ? base : `${base}/`;
}

// An id of an address: a segment of a path, decoded; null when it is not one (empty, too long, a slash in it)
function idOf(segment) {
  let id;
  try { id = decodeURIComponent(segment); }
  catch { return null; }
  return id && id.length <= MAX_ID && !id.includes('/') ? id : null;
}

function versionOf(text) {
  return text !== null && /^[1-9]\d{0,8}$/.test(text) ? Number(text) : null;
}

// The route of an address (a URL, or { pathname, search }) under `base`:
//   { page: 'root' }                                the base itself
//   { page: 'new' }
//   { page: 'chat', id, artifact, version, view }   (artifact, version: null when the address has none)
//   { page: 'artifact', id, version, view }
//   { page: 'skill', id }
//   { page: 'host', path }                          another address under the base: `path` after it, with its query
//   null                                            an address that is not under the base
// `id` is null for a segment that is not an id (the conversation, the artifact or the skill is then unknown).
export function parseAddress(address, base) {
  const root = checkBase(base);
  const pathname = String(address.pathname || '');
  const search = String(address.search || '');
  if (pathname === root || `${pathname}/` === root) {
    return { page: 'root' };
  }
  if (!pathname.startsWith(root)) {
    return null;
  }
  const rest = pathname.slice(root.length);
  const [page, segment, ...more] = rest.split('/');
  const params = new URLSearchParams(search);
  if (page === 'new' && segment === undefined) {
    return { page: 'new' };
  }
  if (page === 'skill' && segment !== undefined && !more.length) {
    return { page, id: idOf(segment) };
  }
  if ((page === 'chat' || page === 'artifact') && segment !== undefined && !more.length) {
    const { view } = decodeState(params);
    const version = versionOf(params.get('version'));
    if (page === 'artifact') {
      return { page, id: idOf(segment), version, view };
    }
    const artifact = params.get('artifact') ? idOf(encodeURIComponent(params.get('artifact'))) : null;
    return { page, id: idOf(segment), artifact, version: artifact ? version : null, view: artifact ? view : {} };
  }
  return { page: 'host', path: rest + search };
}

// The address of a route under `base`: a path with its query, never an origin
export function formatAddress(route, base) {
  const root = checkBase(base);
  const query = (pairs, view) => {
    const params = new URLSearchParams(pairs.filter(([, value]) => value !== null && value !== undefined).map(([name, value]) => [name, String(value)]));
    const text = [params.toString(), view && Object.keys(view).length ? encodeState({ view }).toString() : ''].filter(Boolean).join('&');
    return text ? `?${text}` : '';
  };
  if (route.page === 'root') {
    return root;
  }
  if (route.page === 'new') {
    return `${root}new`;
  }
  if (route.page === 'chat') {
    return `${root}chat/${encodeURIComponent(route.id)}${route.artifact ? query([['artifact', route.artifact], ['version', route.version]], route.view) : ''}`;
  }
  if (route.page === 'artifact') {
    return `${root}artifact/${encodeURIComponent(route.id)}${query([['version', route.version]], route.view)}`;
  }
  if (route.page === 'skill') {
    return `${root}skill/${encodeURIComponent(route.id)}`;
  }
  if (route.page === 'host') {
    return `${root}${String(route.path || '').replace(/^\/+/, '')}`;
  }
  throw new TypeError(`A route of the chat kit is one of ${PAGES.join(', ')} or host, not ${route.page}`);
}

// What the history does to go from the address of `from` to that of `to` (two routes, `from` null at start-up):
// 'none' (the same address), 'replace' (the same page: another artifact, version or value of the view in the panel
// of the same conversation; another version or value of the view of the same artifact alone; or the start-up),
// 'push' (another page: another conversation, a new one, the artifact alone or back to its conversation, a skill,
// a page of the host). The kit replaces in three more cases, which it decides itself: the first message of a new conversation
// (`new` leaves the history), an unknown address sent to `new`, a conversation deleted.
export function historyMode(from, to, base) {
  if (!from) {
    return 'replace';
  }
  if (formatAddress(from, base) === formatAddress(to, base)) {
    return 'none';
  }
  if (from.page === to.page && (to.page === 'chat' || to.page === 'artifact') && from.id === to.id) {
    return 'replace';
  }
  return 'push';
}
