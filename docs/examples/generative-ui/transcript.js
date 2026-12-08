// The transcript of a recorded conversation, the same for A2UI (a2ui.js), json-render (json-render.js) and Markdoc
// (markdoc.js): the question of the viewer, what the agent sent (its JSON or its text, folded), what the validator sent back, and the answer
// drawn by the renderer of the framework. What the viewer does in an answer (a filter, a button) goes back to
// the agent: its payload is added to the transcript, and the recorded answer to that action is drawn.
//
// A framework gives three functions:
// - check(reply): { ok, errors, problems } where problems is the text sent back to the agent;
// - render(reply, holder, { turn }): draws a reply the validator accepted, in `holder`;
// - kind(reply): what the agent sent, in the words of the framework ("createSurface", "spec", "Markdoc").
// and calls `action(name, payload)` (returned by startConversation) when the viewer acts.
//
// window.example holds what happened, for the browser tests: the turns, the problems, the actions.

const make = (tag, className, text) => {
  const element = document.createElement(tag);
  if (className) {
    element.className = className;
  }
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
};

function folded(summary, value) {
  const details = make('details', 'sent');
  // A Markdoc answer is text: shown as the agent wrote it
  details.append(make('summary', '', summary), make('pre', '', typeof value === 'string' ? value : JSON.stringify(value, null, 2)));
  return details;
}

function bubble(who, label) {
  const entry = make('div', `entry entry--${who}`);
  entry.append(make('div', 'entry__who', label));
  const body = make('div', 'entry__body');
  entry.append(body);
  return { entry, body };
}

export function startConversation({ conversation, transcript, check, render, kind }) {
  const example = { turns: [], problems: [], actions: [], pending: [] };
  window.example = example;
  const waiting = [];

  async function reply(turn, messages, list) {
    const index = turn.replies.length;
    const { entry, body } = bubble('agent', 'Agent');
    list.append(entry);
    body.append(folded(`What the agent sent: ${kind(messages)}`, messages));
    const result = check(messages);
    if (!result.ok) {
      entry.dataset.state = 'refused';
      body.prepend(make('p', 'refused', 'Refused by the validator before it is drawn. Nothing reached the viewer.'));
      example.problems.push(...result.errors);
      const back = bubble('validator', 'Validator → agent');
      back.entry.dataset.state = 'sent';
      back.body.append(make('pre', 'problems', result.problems));
      list.append(back.entry);
      turn.replies.push({ index, state: 'refused', errors: result.errors, problems: result.problems });
      return false;
    }
    const holder = make('div', 'surface');
    body.append(holder);
    await render(messages, holder, { turn: turn.index });
    entry.dataset.state = 'rendered';
    turn.replies.push({ index, state: 'rendered' });
    return true;
  }

  async function play(recorded, index, list) {
    const turn = { index, user: recorded.user ?? null, action: recorded.action ?? null, replies: [] };
    example.turns.push(turn);
    for (const messages of recorded.replies) {
      if (await reply(turn, messages, list)) {
        break;  // a reply drawn ends the turn; a refused one is followed by the agent's next try
      }
    }
  }

  async function start() {
    const turns = conversation.turns;
    for (const [index, recorded] of turns.entries()) {
      const article = make('article', 'turn');
      article.dataset.turn = String(index + 1);
      transcript.append(article);
      if (recorded.action) {
        // Played when the viewer acts: until then, a hint
        const hint = make('p', 'hint', 'Pick a period or a channel in the answer above: what the agent receives, and its answer, appear here.');
        article.append(hint);
        waiting.push({ recorded, index, article, hint });
        example.pending.push(recorded.action);
        continue;
      }
      const { entry, body } = bubble('user', 'You');
      body.append(make('p', '', recorded.user));
      article.append(entry);
      await play(recorded, index, article);
    }
  }

  // The viewer acted in an answer: the payload goes to the agent; the first time, the recorded answer is drawn
  async function action(name, payload) {
    example.actions.push({ name, payload });
    const found = waiting.findIndex((item) => item.recorded.action === name);
    const article = found >= 0 ? waiting[found].article : make('article', 'turn');
    if (found < 0) {
      article.dataset.action = name;
      transcript.append(article);
    }
    waiting[found]?.hint.remove();
    const { entry, body } = bubble('action', 'Viewer → agent');
    entry.dataset.action = name;
    body.append(make('p', '', 'The viewer acted in an answer. The application sends the agent:'));
    body.append(make('pre', 'payload', JSON.stringify(payload, null, 2)));
    if (found < 0) {
      body.append(make('p', 'hint', 'This recording has no answer to it: a live agent would answer here.'));
    }
    article.append(entry);
    article.scrollIntoView?.({ block: 'nearest' });
    if (found >= 0) {
      const { recorded, index } = waiting.splice(found, 1)[0];
      example.pending.splice(example.pending.indexOf(name), 1);
      await play(recorded, index, article);
    }
  }

  return { start, action, example };
}
