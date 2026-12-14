// What keeps a component from drawing itself again and again.
//
// Seen in a Docusaurus site whose Babel compiled dist/bi-components.js again: the score cards threw while drawing, and the
// page froze. Their error state wrote `data-state` on the element, the attribute watcher took it for a change made by
// the page (Babel had turned `[...map]` into `[].concat(map)`, and the records could no longer be read), the component
// drew again, threw again, wrote `data-state` again... Two guards:
// - `watchAttributes` compares the attributes themselves, never the records: what a component writes on itself is
//   never a change;
// - `RenderGuard`: after a render that throws, the component keeps its error and does not render again until what it
//   shows changes (its attributes, the filters, its language), and it stops if failures keep coming anyway.
//
// No DOM here beyond the element given: tests/render_guard.test.mjs runs it in Node. Written without spreading a
// Map or a Set, for the same reason.

// Attributes that do not describe what a component shows: set by the component itself (data-state),
// or by the page for its layout (class, style...).
export const IGNORED_ATTRIBUTES = /^(data-|aria-)|^(class|style|id|hidden|slot|role|tabindex)$/;

// The attributes that describe what `element` shows, as { name: value }
export function attributesOf(element) {
  const found = {};
  for (let index = 0; index < element.attributes.length; index += 1) {
    const { name, value } = element.attributes[index];
    if (!IGNORED_ATTRIBUTES.test(name)) {
      found[name] = value;
    }
  }
  return found;
}

// Calls `onChange(names)` when attributes of `element` change: once for the changes made together (a
// framework re-rendering a component, a script setting several attributes), and only for a value that
// differs from the previous one. Returns a function that stops.
export function watchAttributes(element, onChange) {
  let before = attributesOf(element);
  const observer = new MutationObserver(() => {
    const now = attributesOf(element);
    const names = Object.keys(Object.assign({}, before, now)).filter((name) => before[name] !== now[name]);
    before = now;
    if (names.length) {
      onChange(names);
    }
  });
  observer.observe(element, { attributes: true });
  return () => observer.disconnect();
}

// Failed renders this close together mean a loop: the component stops until a quiet moment
export const LOOP_FAILURES = 10;
export const LOOP_WINDOW_MS = 2000;
// So do this many failed renders in a row, with nothing drawn in between, however far apart: on a slow machine each
// render waits for its query, and renders asked again and again may then never fit `LOOP_FAILURES` in `LOOP_WINDOW_MS`
export const LOOP_CONSECUTIVE = 10;

export class RenderGuard {

  // `now`: the clock, in milliseconds (Date.now by default; a test gives its own)
  constructor({ limit = LOOP_FAILURES, windowMs = LOOP_WINDOW_MS, consecutive = LOOP_CONSECUTIVE, now = () => Date.now() } = {}) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.consecutive = consecutive;
    this.now = now;
    this.failure = null;  // { inputs, message, stopped, asked: when a render was last asked }
    this.times = [];      // when the last renders failed
    this.inRow = 0;       // failed renders since the last one that drew, or since the component last stopped
  }

  // Whether a render may run. `inputs`: a text of everything the render depends on. `force`: asked again by the data
  // (a reload, new variables), which `inputs` does not hold: it runs once more, unless the component has stopped.
  allows(inputs, { force = false } = {}) {
    const failure = this.failure;
    if (!failure) {
      return true;
    }
    if (failure.stopped) {
      // In a loop, even a change waits for a quiet moment (no render asked for `windowMs`); after it, only a change renders
      const now = this.now();
      const quiet = now - failure.asked >= this.windowMs;
      failure.asked = now;
      return quiet && inputs !== failure.inputs;
    }
    return force || inputs !== failure.inputs;
  }

  // A render threw. Returns { log, stopped }: `log` the first time this message is seen (a component logs an error
  // once, not at each render), `stopped` when this failure is the one that stops the component.
  failed(inputs, message) {
    const at = this.now();
    this.times = this.times.filter((time) => at - time < this.windowMs);
    this.times.push(at);
    this.inRow += 1;
    const previous = this.failure;
    const stopped = this.times.length >= this.limit || this.inRow >= this.consecutive;
    if (stopped) {
      // Counted again from here: after a quiet moment, a change renders as it did before the loop
      this.inRow = 0;
    }
    this.failure = { inputs, message, stopped, asked: at };
    return { log: !previous || previous.message !== message, stopped: stopped && !previous?.stopped };
  }

  // A render showed something (an answer, nothing to show, a message to choose a filter): the past failures are forgotten
  succeeded() {
    this.failure = null;
    this.times = [];
    this.inRow = 0;
  }

}
