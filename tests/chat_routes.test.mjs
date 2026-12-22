// The addresses of the chat kit (src/chat_routes.js): read and written under a base, and what the history does
// between two of them (a new entry when the page changes, the same entry when the state of the same page changes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkBase, formatAddress, historyMode, parseAddress } from '../src/chat_routes.js';
import { formatAddress as exported, parseAddress as exportedParse } from '../src/bi-components-chat.js';

const at = (url, base = '/app/') => parseAddress(new URL(url, 'https://example.com'), base);

test('the base is a path from the root, with a slash at its end', () => {
  assert.equal(checkBase('/'), '/');
  assert.equal(checkBase('/app'), '/app/');
  assert.equal(checkBase('/a/b/'), '/a/b/');
  for (const wrong of ['app/', 'https://example.com/app/', '//evil.com/', '/app?x=1', '', null, true]) {
    assert.throws(() => checkBase(wrong), /history\.base is the path the page is served at/, String(wrong));
  }
});

test('each resource has its address under the base', () => {
  assert.deepEqual(at('/app/'), { page: 'root' });
  assert.deepEqual(at('/app'), { page: 'root' });
  assert.deepEqual(at('/app/new'), { page: 'new' });
  assert.deepEqual(at('/app/chat/c-1'), { page: 'chat', id: 'c-1', artifact: null, version: null, view: {} });
  assert.deepEqual(at('/app/chat/c-1?artifact=a.2&version=3&v.tab=json:2'), { page: 'chat', id: 'c-1', artifact: 'a.2', version: 3, view: { tab: 2 } });
  // A version or values of the view without an artifact mean nothing in a conversation
  assert.deepEqual(at('/app/chat/c-1?version=3&v.tab=x'), { page: 'chat', id: 'c-1', artifact: null, version: null, view: {} });
  assert.deepEqual(at('/app/artifact/a1'), { page: 'artifact', id: 'a1', version: null, view: {} });
  assert.deepEqual(at('/app/artifact/a1?version=2&v.measures-explorer.dimension=country'), { page: 'artifact', id: 'a1', version: 2, view: { 'measures-explorer.dimension': 'country' } });
  assert.deepEqual(at('/app/skill/churn'), { page: 'skill', id: 'churn' });
  assert.equal(at('/app/skill/').id, null);
  assert.deepEqual(at('/app/skills/churn'), { page: 'host', path: 'skills/churn' });
  // A version that is not a number from 1 is none
  assert.equal(at('/app/artifact/a1?version=0').version, null);
  assert.equal(at('/app/artifact/a1?version=two').version, null);
  // An id that is not one: null (the conversation or the artifact is unknown)
  assert.equal(at('/app/chat/%E0%A4%A').id, null);
  assert.equal(at(`/app/chat/${'x'.repeat(129)}`).id, null);
  // Any other address under the base is a page of the host, with its query; outside the base, none
  assert.deepEqual(at('/app/artifacts?tab=email'), { page: 'host', path: 'artifacts?tab=email' });
  assert.deepEqual(at('/app/chat'), { page: 'host', path: 'chat' });
  assert.deepEqual(at('/app/chat/c-1/more'), { page: 'host', path: 'chat/c-1/more' });
  assert.deepEqual(at('/app/new/x'), { page: 'host', path: 'new/x' });
  assert.equal(at('/other/new'), null);
  assert.deepEqual(at('/new', '/'), { page: 'new' });
});

test('an address is written as it is read', () => {
  const routes = [
    [{ page: 'root' }, '/app/'],
    [{ page: 'new' }, '/app/new'],
    [{ page: 'chat', id: 'c-1', artifact: null, version: null, view: {} }, '/app/chat/c-1'],
    [{ page: 'chat', id: 'c-1', artifact: 'a1', version: null, view: {} }, '/app/chat/c-1?artifact=a1'],
    [{ page: 'chat', id: 'c-1', artifact: 'a1', version: 2, view: { tab: 'Sales & costs' } }, '/app/chat/c-1?artifact=a1&version=2&v.tab=Sales+%26+costs'],
    [{ page: 'artifact', id: 'a1', version: null, view: {} }, '/app/artifact/a1'],
    [{ page: 'artifact', id: 'a1', version: 4, view: { open: true } }, '/app/artifact/a1?version=4&v.open=json%3Atrue'],
    [{ page: 'host', path: 'skills/pareto?x=1' }, '/app/skills/pareto?x=1'],
  ];
  for (const [route, address] of routes) {
    assert.equal(formatAddress(route, '/app/'), address);
    if (route.page !== 'root') {
      assert.deepEqual(at(address), route, address);
    }
  }
  assert.equal(formatAddress({ page: 'skill', id: 'churn' }, '/app/'), '/app/skill/churn');
  // An id is a segment of the path, encoded
  assert.equal(formatAddress({ page: 'chat', id: 'a b/c', artifact: null }, '/'), '/chat/a%20b%2Fc');
  assert.throws(() => formatAddress({ page: 'other' }, '/'), /new, chat, artifact, skill or host/);
  assert.equal(exported, formatAddress);
  assert.equal(exportedParse, parseAddress);
});

test('a new entry of the history when the page changes, the same entry when its state changes', () => {
  const chat = (id, artifact = null, version = null, view = {}) => ({ page: 'chat', id, artifact, version, view });
  const alone = (id, version = null, view = {}) => ({ page: 'artifact', id, version, view });
  assert.equal(historyMode(chat('c1'), { page: 'skill', id: 's' }, '/'), 'push');
  assert.equal(historyMode({ page: 'skill', id: 's' }, { page: 'skill', id: 't' }, '/'), 'push');
  const cases = [
    [null, { page: 'new' }, 'replace'],                      // the start
    [{ page: 'new' }, { page: 'new' }, 'none'],
    [chat('c1'), chat('c1'), 'none'],
    [{ page: 'new' }, chat('c1'), 'push'],                   // a conversation of the list (the first message: the kit replaces)
    [chat('c1'), chat('c2'), 'push'],
    [chat('c1'), { page: 'new' }, 'push'],
    [chat('c1'), chat('c1', 'a1'), 'replace'],               // the panel opens on an artifact, by itself or by a card
    [chat('c1', 'a1'), chat('c1', 'a2'), 'replace'],         // another artifact
    [chat('c1', 'a1'), chat('c1', 'a1', 1), 'replace'],      // another version
    [chat('c1', 'a1'), chat('c1', 'a1', null, { tab: 'x' }), 'replace'],   // a value of the view
    [chat('c1', 'a1'), alone('a1'), 'push'],                 // Expand
    [alone('a1'), chat('c1', 'a1'), 'push'],                 // Show the conversation
    [alone('a1'), alone('a1', 2), 'replace'],
    [alone('a1'), alone('a2'), 'push'],
    [{ page: 'host', path: 'artifacts' }, alone('a1'), 'push'],   // from a page of the host
    [{ page: 'host', path: 'artifacts' }, chat('c1', 'a1'), 'push'],
    [chat('c1'), { page: 'host', path: 'artifacts' }, 'push'],
  ];
  for (const [from, to, mode] of cases) {
    assert.equal(historyMode(from, to, '/app/'), mode, `${JSON.stringify(from)} -> ${JSON.stringify(to)}`);
  }
});
