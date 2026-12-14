// The guard of the render loop (src/components/render_guard.js): a component whose render throws shows its error once
// and does not render again until what it shows changes. Seen in a Docusaurus site, where the page froze.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RenderGuard, attributesOf, watchAttributes, LOOP_FAILURES, LOOP_WINDOW_MS, LOOP_CONSECUTIVE } from '../src/components/render_guard.js';

// An element with attributes, and a MutationObserver that is called by hand
function fakeElement(attributes) {
  const element = {
    values: { ...attributes },
    get attributes() {
      return Object.entries(this.values).map(([name, value]) => ({ name, value }));
    },
    set(name, value) {
      this.values[name] = value;
    },
  };
  return element;
}
let observers = [];
globalThis.MutationObserver = class {
  constructor(callback) {
    this.callback = callback;
    observers.push(this);
  }
  observe() {}
  disconnect() {
    observers = observers.filter((observer) => observer !== this);
  }
};
// The records are not read: give them unreadable, as a bundle compiled by Babel (loose) once made them
const mutate = () => observers.forEach((observer) => observer.callback([{ attributeName: undefined, oldValue: undefined }]));

test('the attributes of a component leave out what it writes on itself and the layout of the page', () => {
  assert.deepEqual(attributesOf(fakeElement({ measure: 'revenue', 'data-state': 'error', class: 'wide', title: 'Revenue' })), { measure: 'revenue', title: 'Revenue' });
});

test('watchAttributes: what a component writes on itself is never a change, whatever the records say', () => {
  const element = fakeElement({ measure: 'revenue', 'data-state': 'loading' });
  const changes = [];
  const stop = watchAttributes(element, (names) => changes.push(names));
  element.set('data-state', 'error');
  mutate();
  element.set('aria-busy', 'true');
  mutate();
  assert.deepEqual(changes, []);
  // A value written again is not a change either
  element.set('measure', 'revenue');
  mutate();
  assert.deepEqual(changes, []);
  element.set('measure', 'orders');
  element.set('title', 'Orders');
  mutate();
  assert.deepEqual(changes, [['measure', 'title']]);
  stop();
  assert.equal(observers.length, 0);
});

// A component that renders on each change of its own state, as one did through watchAttributes: render -> throw ->
// error state -> render... The guard ends it at the first failure.
test('a render that throws is not run again for the same inputs', () => {
  const guard = new RenderGuard();
  let draws = 0;
  const render = (inputs, options) => {
    if (guard.failure && !guard.allows(inputs, options)) {
      return false;
    }
    draws += 1;
    guard.failed(inputs, "Cannot read properties of undefined (reading 'values')");
    return true;
  };
  for (let i = 0; i < 1000; i += 1) {
    render('same');
  }
  assert.equal(draws, 1);
  // Other inputs (an attribute, a filter): once more, then it waits again
  assert.equal(render('other'), true);
  assert.equal(render('other'), false);
  // Asked again by the data (a reload): once more
  assert.equal(render('other', { force: true }), true);
  assert.equal(draws, 3);
});

test('an error is logged once, a new one too, and a success forgets them', () => {
  const guard = new RenderGuard();
  assert.equal(guard.failed('a', 'boom').log, true);
  assert.equal(guard.failed('b', 'boom').log, false);
  assert.equal(guard.failed('b', 'other').log, true);
  guard.succeeded();
  assert.equal(guard.failure, null);
  assert.equal(guard.allows('b'), true);
  assert.equal(guard.failed('b', 'other').log, true);
});

test('failures that keep coming stop the component, even when its inputs change, until a quiet moment', () => {
  let now = 0;
  const guard = new RenderGuard({ now: () => now });
  let stops = 0;
  let draws = 0;
  // A render forced every 10 ms, with new inputs each time: a loop the inputs alone cannot see
  for (let i = 0; i < 500; i += 1) {
    now += 10;
    if (!guard.failure || guard.allows(`inputs ${i}`, { force: true })) {
      draws += 1;
      stops += guard.failed(`inputs ${i}`, 'boom').stopped ? 1 : 0;
    }
  }
  assert.equal(draws, LOOP_FAILURES);
  assert.equal(stops, 1);
  // Stopped: the inputs of the last failure never render again, even forced
  now += LOOP_WINDOW_MS * 10;
  assert.equal(guard.allows(`inputs ${LOOP_FAILURES - 1}`, { force: true }), false);
  // After a quiet moment, a change renders once more
  now += LOOP_WINDOW_MS;
  assert.equal(guard.allows('new inputs'), true);
});

test('failures far apart, with a success in between, never stop the component', () => {
  let now = 0;
  const guard = new RenderGuard({ now: () => now });
  for (let i = 0; i < 50; i += 1) {
    now += LOOP_WINDOW_MS / 4;
    assert.equal(guard.allows(`inputs ${i}`), true);
    assert.equal(guard.failed(`inputs ${i}`, 'boom').stopped, false);
    if (i % (LOOP_CONSECUTIVE - 1) === LOOP_CONSECUTIVE - 2) {
      guard.succeeded();
    }
  }
});

// On a slow machine each forced render waits for its query: failures come more than windowMs / limit apart, and the
// window alone never sees the loop. Failures in a row, with nothing drawn in between, stop it whatever the clock says.
for (const gap of [0, 250, 1000, LOOP_WINDOW_MS - 1]) {
  test(`failures in a row stop the component, ${gap} ms apart`, () => {
    let now = 0;
    const guard = new RenderGuard({ now: () => now });
    let draws = 0;
    let stops = 0;
    for (let i = 0; i < 100; i += 1) {
      now += gap;
      if (!guard.failure || guard.allows(`inputs ${i}`, { force: true })) {
        draws += 1;
        stops += guard.failed(`inputs ${i}`, 'boom').stopped ? 1 : 0;
      }
    }
    // Asked every `gap` ms, less than the window: never a quiet moment, never drawn again
    assert.equal(draws, Math.min(LOOP_FAILURES, LOOP_CONSECUTIVE));
    assert.equal(stops, 1);
  });
}

test('the clock is the one given: failures in the window stop the component before the count in a row', () => {
  let now = 0;
  const guard = new RenderGuard({ limit: 3, windowMs: 1000, consecutive: 100, now: () => now });
  assert.equal(guard.failed('a', 'boom').stopped, false);
  now += 400;
  assert.equal(guard.failed('b', 'boom').stopped, false);
  now += 400;
  assert.equal(guard.failed('c', 'boom').stopped, true);
  // Stopped: asked 999 ms later, no quiet moment yet; 1000 ms after that last ask, a change renders
  now += 999;
  assert.equal(guard.allows('d'), false);
  now += 1000;
  assert.equal(guard.allows('d'), true);
});

test('after a stop and a quiet moment, the count in a row starts again', () => {
  let now = 0;
  const guard = new RenderGuard({ limit: 1000, consecutive: 3, now: () => now });
  const fail = (inputs) => guard.failed(inputs, 'boom').stopped;
  assert.deepEqual([fail('a'), fail('b'), fail('c')], [false, false, true]);
  now += LOOP_WINDOW_MS;
  assert.equal(guard.allows('d'), true);
  // Once more: it renders, fails, and is no longer stopped (3 more in a row are needed)
  assert.equal(fail('d'), false);
  assert.equal(guard.allows('e'), true);
  assert.deepEqual([fail('e'), fail('f')], [false, true]);
  // A success forgets everything
  guard.succeeded();
  assert.deepEqual([fail('g'), fail('h')], [false, false]);
});
