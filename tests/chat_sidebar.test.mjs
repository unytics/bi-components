// The conversations of the sidebar of the chat kit (src/bi-components-chat.js): what a page saves (with contract),
// what it opens again (refused when of another contract), the browser when the server keeps none, the routes of the
// server through the one function that sends every request of the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserConversations, createClient, newId, openedConversation, savedConversation } from '../src/bi-components-chat.js';

const storage = (items = {}) => ({
  items,
  getItem: (key) => (key in items ? items[key] : null),
  setItem: (key, value) => { items[key] = String(value); },
  removeItem: (key) => { delete items[key]; },
});

const conversation = {
  id: 'c1', title: 'Revenue', model: 'Fast', live: true, metadata: { account: 'acc-42', scope: ['west'] },
  history: [{ role: 'user', content: 'Revenue?' }],
  messages: [{ role: 'user', text: 'Revenue?' }, { role: 'assistant', parts: [{ type: 'text', text: 'Up.' }] }, { role: 'assistant', pending: true, live: {} }],
};

test('a new id follows the rules of the stores: 16 hexadecimal digits', () => {
  assert.match(newId(), /^[0-9a-f]{16}$/);
  assert.notEqual(newId(), newId());
});

test('a conversation is saved with contract and the metadata of the host, without the answer being written', () => {
  assert.deepEqual(savedConversation(conversation), {
    contract: 2, title: 'Revenue', model: 'Fast', history: conversation.history, messages: conversation.messages.slice(0, 2),
    metadata: { account: 'acc-42', scope: ['west'] },
  });
  assert.equal(savedConversation({ title: 'New', messages: [] }).model, null);
  assert.deepEqual(savedConversation({ title: 'New', messages: [] }).metadata, {});
});

test('a conversation of another contract, or of none, is refused with both numbers', () => {
  const opened = openedConversation({ contract: 2, id: 'c1', title: 'Revenue', messages: [], history: [], model: null, created_at: 'x' });
  assert.deepEqual(opened, { id: 'c1', title: 'Revenue', messages: [], history: [], metadata: {} });
  assert.equal(openedConversation({ contract: 2, id: 'c1', model: 'Deep' }).model, 'Deep');
  assert.deepEqual(openedConversation({ contract: 2, id: 'c1', metadata: { account: 'acc-7' } }).metadata, { account: 'acc-7' });
  assert.throws(() => openedConversation({ id: 'c1' }), /The server gave a conversation of contract none: this page reads contract 2/);
  assert.throws(() => openedConversation({ contract: 3, id: 'c1' }), /of contract 3: this page reads contract 2\. Load the page of the version of BI Components that saved it/);
});

test('the browser keeps them, with contract: saved, listed the most recent first, opened, renamed, deleted', async () => {
  const kept = storage();
  const store = browserConversations(kept, 'key');
  assert.deepEqual(await store.list(), { conversations: [], next_cursor: null });
  await store.save('c1', savedConversation(conversation));
  await store.save('c2', savedConversation({ ...conversation, title: 'Orders' }));
  const data = JSON.parse(kept.items.key);
  assert.equal(data.contract, 2);
  assert.deepEqual(data.conversations.map((item) => [item.id, item.title, 'contract' in item]), [['c2', 'Orders', false], ['c1', 'Revenue', false]]);
  assert.deepEqual((await store.list()).conversations.map((item) => [item.id, item.message_count, item.metadata.account]), [['c2', 2, 'acc-42'], ['c1', 2, 'acc-42']]);
  // Saved again: first, replaced, its creation kept
  const created = data.conversations[1].created_at;
  await store.save('c1', savedConversation({ ...conversation, title: 'Revenue by country' }));
  const again = JSON.parse(kept.items.key).conversations;
  assert.deepEqual([again.length, again[0].id, again[0].title, again[0].created_at], [2, 'c1', 'Revenue by country', created]);
  assert.deepEqual(await store.open('c1'), { id: 'c1', title: 'Revenue by country', messages: conversation.messages.slice(0, 2), history: conversation.history, model: 'Fast',
    metadata: conversation.metadata });
  await store.rename('c2', 'Orders by month');
  assert.equal((await store.open('c2')).title, 'Orders by month');
  await store.delete('c2');
  assert.deepEqual((await store.list()).conversations.map((item) => item.id), ['c1']);
  await assert.rejects(store.open('c2'), /No such conversation/);
});

test('the browser keeps the most recent ones only', async () => {
  const kept = storage();
  const store = browserConversations(kept, 'key', { max: 2 });
  for (const id of ['a', 'b', 'c']) {
    await store.save(id, savedConversation({ title: id, messages: [] }));
  }
  assert.deepEqual((await store.list()).conversations.map((item) => item.id), ['c', 'b']);
});

test('conversations kept by another version are refused and left as they are, until cleared', async () => {
  for (const text of [JSON.stringify({ contract: 1, conversations: [] }), JSON.stringify({ conversations: [] }), 'not json']) {
    const kept = storage({ key: text });
    const store = browserConversations(kept, 'key');
    await assert.rejects(store.list(), /The conversations kept in this browser are of contract (1|none): this page reads contract 2\. They are left as they are/);
    await assert.rejects(store.save('c1', savedConversation(conversation)), /contract/);
    assert.equal(kept.items.key, text);
    store.clear();
    assert.deepEqual(await store.list(), { conversations: [], next_cursor: null });
  }
});

test('the routes of the server, through the one function that sends every request', async () => {
  const sent = [];
  const answers = {
    'GET api/conversations': { conversations: [{ id: 'c1' }], next_cursor: '7' },
    'GET api/conversations?limit=20&cursor=7': { conversations: [], next_cursor: null },
    'GET api/conversations/c1': { contract: 2, id: 'c1', title: 'Revenue', messages: [], history: [] },
    'GET api/conversations/old': { id: 'old', title: 'Old' },
    'PUT api/conversations/git.weekly-review': { id: 'git.weekly-review', updated_at: 'now' },
    'PATCH api/conversations/c1': { id: 'c1', title: 'Sales' },
    'DELETE api/conversations/c1': { deleted: true },
  };
  const request = async (url, init = {}) => {
    sent.push([init.method || 'GET', url, init.json]);
    const found = answers[`${init.method || 'GET'} ${url}`];
    return new Response(JSON.stringify(found || { detail: 'No such conversation' }), { status: found ? 200 : 404 });
  };
  const store = createClient({ api: 'api/', request }).conversations;
  assert.equal((await store.list()).next_cursor, '7');
  assert.deepEqual((await store.list({ cursor: '7', limit: 20 })).conversations, []);
  assert.equal((await store.open('c1')).title, 'Revenue');
  await assert.rejects(store.open('old'), /contract none/);
  await store.save('git.weekly-review', savedConversation(conversation));
  await store.rename('c1', 'Sales');
  await store.delete('c1');
  const missing = await store.open('nobody').catch((error) => error);
  assert.deepEqual([missing.message, missing.status], ['No such conversation', 404]);
  assert.deepEqual(sent.slice(4).map(([method, path, body]) => [method, path, body?.contract ?? body?.title]),
    [['PUT', 'api/conversations/git.weekly-review', 2], ['PATCH', 'api/conversations/c1', 'Sales'], ['DELETE', 'api/conversations/c1', undefined], ['GET', 'api/conversations/nobody', undefined]]);
});
