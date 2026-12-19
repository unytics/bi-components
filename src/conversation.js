// The conversation loop: a question, a model, a dashboard that passes the validator.
//
//   import { createConversation } from 'bi-components';   // dist/bi-components-host.js
//
//   const conversation = createConversation({ model, measures });   // model: your function, any provider
//   const answer = await conversation.ask('Revenue by country, compared with last year');
//   if (answer.ok) { dashboard.load(answer.html); }
//
// `ask` sends the system prompt and the conversation to `model`, takes the HTML block of its answer, checks it
// with validateDashboard, and gives the problems back to the model, at most `maxCorrections` times. It returns
// the last dashboard, the problems seen on the way, and the history for the next question.
//
// No provider is built in. `model({ system, messages })` is yours: it calls the model of your choice and returns
// its text. `messages` is a list of { role: 'user' | 'assistant', content: text }, the shape every chat API takes.
// The Python package does the same (bi_components.prompt): the cases of tests/fixtures/conversation.json
// run in both languages. Pure: no DOM.
import { validateDashboard } from './validate.js';
import { MANIFEST, bundleManifest, componentsReference } from './manifest.js';
import { measuresDictionary, measuresText } from './measures.js';
import { emitEvent, clock, since } from './events.js';

// What a model is told besides the tags and the names. Replace it with `instructions` to describe your own
// look (a CSS framework the frame loads, your classes): see the system prompt of the playground.
export const DEFAULT_INSTRUCTIONS = `You build dashboards with BI Components for people who do not code.

Answer with one or two plain sentences, then ONE block of HTML in \`\`\`html fences. No explanation of the code.

- The HTML is a fragment: no <html>, <head> or <body>. It runs in a sandboxed frame that loads nothing: no external script, style, image or font.
- Use only the names of the data dictionary below. Any other measure or dimension is refused.
- Keep each chart to one or two measures.
- When asked to change the dashboard, answer with the whole dashboard again.
- When you comment on figures, write a <bi-markdown> after the components it comments on, with a <bi-value> for every figure: never type a number you read in the text.`;

// The warnings that are mistakes when a model writes the page: it has no elements or attributes of its own
// (markdown-figure: a figure typed in the text of a <bi-markdown>, which a <bi-value> would compute)
export const MODEL_WARNINGS = ['unknown-tag', 'unknown-attribute', 'markdown-figure'];

const MAX_PROBLEMS = 20;  // in one correction message: the first ones are enough to fix the page

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const names = (list) => (Array.isArray(list) ? list.filter((name) => typeof name === 'string') : []);

// The data dictionary as text, from one of three sources:
// - measures: the JSON of a file of measures (labels, descriptions, synonyms, params)
// - capabilities: what an engine answers to { mode: 'capabilities' }
// - dictionary: { measures, dimensions, attributes, synonyms }, names only
export function dictionaryText({ measures, capabilities, dictionary } = {}) {
  if (measures) {
    return measuresText(measures);
  }
  if (capabilities) {
    const found = isObject(capabilities.dictionary) ? capabilities.dictionary : {};
    return measuresText({
      measures: Array.isArray(found.measures) ? found.measures.filter(isObject) : [],
      dimensions: Array.isArray(found.dimensions) ? found.dimensions.filter(isObject) : [],
      params: isObject(capabilities.params) ? capabilities.params : {},
    });
  }
  if (dictionary) {
    const synonyms = isObject(dictionary.synonyms) ? dictionary.synonyms : {};
    const item = (name) => {
      const words = Object.keys(synonyms).filter((word) => synonyms[word] === name);
      return words.length ? { name, synonyms: words } : { name };
    };
    return measuresText({
      measures: names(dictionary.measures).map(item),
      dimensions: [...names(dictionary.dimensions), ...names(dictionary.attributes)].map(item),
    });
  }
  return '';
}

// The system prompt: the instructions, the reference of the tags, the data dictionary. createConversation gives the
// reference of its capabilities, which leaves out what the engine refuses (componentsReference).
export function systemPrompt({ instructions = DEFAULT_INSTRUCTIONS, reference = componentsReference(MANIFEST), dictionary = '' } = {}) {
  return [instructions.trim(), reference.trim(), `## Data dictionary\n\n${dictionary.trim() || 'No dictionary was given.'}`].join('\n\n');
}

// The HTML block of an answer, and the text around it: { html, reply }. html is null when there is none.
// The last ```html block; else the last fenced block that starts with a tag; else the whole answer when it is
// HTML. A block cut by the end of the answer (a model that hit its limit) is taken to the end: the validator
// then says what is missing. The reply is the text without any block of HTML: what a person reads.
export function extractHtml(text) {
  const answer = String(text ?? '');
  const blocks = Array.from(answer.matchAll(/```[ \t]*([\w-]*)[^\n]*\n([\s\S]*?)(?:```|$)/g));
  const isHtml = (match) => match[1].toLowerCase() === 'html';
  const startsWithTag = (match) => !match[1] && match[2].trim().startsWith('<');
  const block = blocks.filter(isHtml).pop() ?? blocks.filter(startsWithTag).pop();
  if (block) {
    let reply = answer;
    for (const match of blocks.filter((item) => isHtml(item) || startsWithTag(item)).reverse()) {
      reply = `${reply.slice(0, match.index)}${reply.slice(match.index + match[0].length)}`;
    }
    return { html: block[2].trim(), reply: tidy(reply) };
  }
  if (answer.trim().startsWith('<')) {
    return { html: answer.trim(), reply: '' };
  }
  return { html: null, reply: tidy(answer) };
}

const tidy = (text) => text.replace(/\n{3,}/g, '\n\n').trim();

// The message that sends the problems back: validator problems ({ line, message }) or texts (a refused query,
// a runtime error, shown by the dashboard).
export function correctionMessage(problems) {
  const lines = (Array.isArray(problems) ? problems : [problems]).map((problem) => {
    if (typeof problem === 'string') {
      return `- ${problem}`;
    }
    return `- ${Number.isInteger(problem?.line) ? `line ${problem.line}: ` : ''}${problem?.message ?? ''}`;
  });
  // Each line once (two attributes of a tag can name the same unknown measure)
  const unique = Array.from(new Set(lines)).slice(0, MAX_PROBLEMS);
  return `The dashboard has problems. Fix them and answer with the whole dashboard again, in one \`\`\`html block:\n${unique.join('\n')}`;
}

const NO_HTML = { code: 'no-html', line: null, message: 'The answer has no HTML block.' };

function newId() {
  return (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/-/g, '').slice(0, 12);
}

// - model({ system, messages }): your function. Returns the text of the model (or a promise of it).
// - measures | capabilities | dictionary: the names the model may use, for the prompt and the validator. With
//   capabilities, the reference in the prompt leaves out what the engine refuses (table and SQL for named measures only)
// - instructions: replace DEFAULT_INSTRUCTIONS; system: replace the whole system prompt
// - bundle: the manifest of a bundle of your own (bi-components bundle), the one the frames load: the reference in the
//   prompt has its components only, and the validator knows them
// - setup: what the validator checks ('sandbox' by default: the dashboard runs in embedDashboard). The reference in
//   the prompt leaves out what that frame refuses or ignores (sources, where, <url-state>)
// - maxCorrections: how many times the problems go back to the model (2)
// - strictWarnings: the warnings treated as problems (MODEL_WARNINGS)
// - validate(html): another validator, returning { errors, warnings }
// - onEvent: the events of the loop (question, validation, correction, answer, model_error)
// - id: names the conversation in the events; each answer is `${id}-${turn}`
export function createConversation(options = {}) {
  const {
    model, measures, capabilities, dictionary, instructions, setup = 'sandbox', maxCorrections = 2, bundle = null,
    strictWarnings = MODEL_WARNINGS, validate, onEvent, history = [],
  } = options;
  if (typeof model !== 'function') {
    throw new TypeError('createConversation needs model({ system, messages }), your function that calls a model and returns its text');
  }
  if (!Number.isInteger(maxCorrections) || maxCorrections < 0) {
    throw new TypeError('maxCorrections is a whole number, 0 or more');
  }
  const system = options.system ?? systemPrompt({
    instructions,
    reference: componentsReference(bundle ? bundleManifest(bundle) : MANIFEST, { capabilities, setup }),
    dictionary: dictionaryText({ measures, capabilities, dictionary }),
  });
  const check = validate ?? ((html) => validateDashboard(html, {
    setup,
    figures: true,
    ...(bundle ? { bundle } : {}),
    ...(measures ? { dictionary: measuresDictionary(measures) } : dictionary ? { dictionary } : {}),
    ...(capabilities ? { capabilities } : {}),
  }));
  const strict = new Set(strictWarnings);

  const conversation = {
    id: options.id ?? newId(),
    system,
    history: [...history],
    async ask(question, past = conversation.history) {
      const started = clock();
      const before = Array.isArray(past) ? past : [];
      const turn = before.filter((message) => message.role === 'user').length + 1;
      const id = `${conversation.id}-${turn}`;
      const emit = (type, fields) => emitEvent(onEvent, id, type, fields);
      const asked = { role: 'user', content: String(question) };
      emit('question', { question: asked.content, turn });

      let messages = [...before, asked];
      const attempts = [];
      let modelMs = 0;
      for (let attempt = 0; attempt <= maxCorrections; attempt += 1) {
        const call = clock();
        let text;
        try {
          text = await model({ system, messages });
        }
        catch (error) {
          emit('model_error', { attempt, message: String(error?.message ?? error).slice(0, 500) });
          throw error;
        }
        modelMs += since(call);
        if (typeof text !== 'string') {
          throw new TypeError(`model must return the text of the model, not ${text === null ? 'null' : typeof text}`);
        }
        const { html, reply } = extractHtml(text);
        let problems = [NO_HTML];
        let warnings = [];
        if (html !== null) {
          const result = check(html);
          problems = [...(result.errors ?? []), ...(result.warnings ?? []).filter((warning) => strict.has(warning.code))];
          warnings = (result.warnings ?? []).filter((warning) => !strict.has(warning.code));
        }
        attempts.push({ text, html, reply, problems, warnings });
        emit('validation', { attempt, ok: !problems.length, errors: problems.map((problem) => problem.message) });
        if (!problems.length || attempt === maxCorrections) {
          break;
        }
        emit('correction', { attempt: attempt + 1, reason: html === null ? 'no-html' : 'validation', errors: problems.map((problem) => problem.message) });
        messages = [...messages, { role: 'assistant', content: text }, { role: 'user', content: correctionMessage(problems) }];
      }

      const last = attempts[attempts.length - 1];
      const answer = {
        id,
        ok: !last.problems.length,
        html: last.html,
        reply: last.reply,
        problems: last.problems,
        warnings: last.warnings,
        corrections: attempts.length - 1,
        attempts,
        // Only the question and the last answer: the corrections cost tokens and teach nothing to the next turn
        history: [...before, asked, { role: 'assistant', content: last.text }],
      };
      conversation.history = answer.history;
      emit('answer', { question: asked.content, ok: answer.ok, corrections: answer.corrections, html: answer.html, duration_ms: since(started), model_ms: modelMs });
      return answer;
    },
  };
  return conversation;
}
