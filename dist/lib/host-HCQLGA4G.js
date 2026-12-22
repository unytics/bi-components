import {
  validateDashboard
} from "./host-QNYXL4O2.js";
import {
  MANIFEST,
  bundleManifest,
  componentsReference
} from "./host-E5UH7JOA.js";

// src/conversation.js
import { measuresDictionary, measuresText } from "../../src/measures.js";
import { emitEvent, clock, since } from "../../src/events.js";
var DEFAULT_INSTRUCTIONS = `You build dashboards with BI Components for people who do not code.

Answer with one or two plain sentences, then ONE block of HTML in \`\`\`html fences. No explanation of the code.

- The HTML is a fragment: no <html>, <head> or <body>. It runs in a sandboxed frame that loads nothing: no external script, style, image or font.
- Use only the names of the data dictionary below. Any other measure or dimension is refused.
- Keep each chart to one or two measures.
- When asked to change the dashboard, answer with the whole dashboard again.
- When you comment on figures, write a <bi-markdown> after the components it comments on, with a <bi-value> for every figure: never type a number you read in the text.`;
var MODEL_WARNINGS = ["unknown-tag", "unknown-attribute", "markdown-figure"];
var MAX_PROBLEMS = 20;
var isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var names = (list) => Array.isArray(list) ? list.filter((name) => typeof name === "string") : [];
function dictionaryText({ measures, capabilities, dictionary } = {}) {
  if (measures) {
    return measuresText(measures);
  }
  if (capabilities) {
    const found = isObject(capabilities.dictionary) ? capabilities.dictionary : {};
    return measuresText({
      measures: Array.isArray(found.measures) ? found.measures.filter(isObject) : [],
      dimensions: Array.isArray(found.dimensions) ? found.dimensions.filter(isObject) : [],
      params: isObject(capabilities.params) ? capabilities.params : {}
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
      dimensions: [...names(dictionary.dimensions), ...names(dictionary.attributes)].map(item)
    });
  }
  return "";
}
function systemPrompt({ instructions = DEFAULT_INSTRUCTIONS, reference = componentsReference(MANIFEST), dictionary = "" } = {}) {
  return [instructions.trim(), reference.trim(), `## Data dictionary

${dictionary.trim() || "No dictionary was given."}`].join("\n\n");
}
function extractHtml(text) {
  const answer = String(text ?? "");
  const blocks = Array.from(answer.matchAll(/```[ \t]*([\w-]*)[^\n]*\n([\s\S]*?)(?:```|$)/g));
  const isHtml = (match) => match[1].toLowerCase() === "html";
  const startsWithTag = (match) => !match[1] && match[2].trim().startsWith("<");
  const block = blocks.filter(isHtml).pop() ?? blocks.filter(startsWithTag).pop();
  if (block) {
    let reply = answer;
    for (const match of blocks.filter((item) => isHtml(item) || startsWithTag(item)).reverse()) {
      reply = `${reply.slice(0, match.index)}${reply.slice(match.index + match[0].length)}`;
    }
    return { html: block[2].trim(), reply: tidy(reply) };
  }
  if (answer.trim().startsWith("<")) {
    return { html: answer.trim(), reply: "" };
  }
  return { html: null, reply: tidy(answer) };
}
var tidy = (text) => text.replace(/\n{3,}/g, "\n\n").trim();
function correctionMessage(problems) {
  const lines = (Array.isArray(problems) ? problems : [problems]).map((problem) => {
    if (typeof problem === "string") {
      return `- ${problem}`;
    }
    return `- ${Number.isInteger(problem?.line) ? `line ${problem.line}: ` : ""}${problem?.message ?? ""}`;
  });
  const unique = Array.from(new Set(lines)).slice(0, MAX_PROBLEMS);
  return `The dashboard has problems. Fix them and answer with the whole dashboard again, in one \`\`\`html block:
${unique.join("\n")}`;
}
var NO_HTML = { code: "no-html", line: null, message: "The answer has no HTML block." };
function newId() {
  return (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/-/g, "").slice(0, 12);
}
function createConversation(options = {}) {
  const {
    model,
    measures,
    capabilities,
    dictionary,
    instructions,
    setup = "sandbox",
    maxCorrections = 2,
    bundle = null,
    strictWarnings = MODEL_WARNINGS,
    validate,
    onEvent,
    history = []
  } = options;
  if (typeof model !== "function") {
    throw new TypeError("createConversation needs model({ system, messages }), your function that calls a model and returns its text");
  }
  if (!Number.isInteger(maxCorrections) || maxCorrections < 0) {
    throw new TypeError("maxCorrections is a whole number, 0 or more");
  }
  const system = options.system ?? systemPrompt({
    instructions,
    reference: componentsReference(bundle ? bundleManifest(bundle) : MANIFEST, { capabilities, setup }),
    dictionary: dictionaryText({ measures, capabilities, dictionary })
  });
  const check = validate ?? ((html) => validateDashboard(html, {
    setup,
    figures: true,
    ...bundle ? { bundle } : {},
    ...measures ? { dictionary: measuresDictionary(measures) } : dictionary ? { dictionary } : {},
    ...capabilities ? { capabilities } : {}
  }));
  const strict = new Set(strictWarnings);
  const conversation = {
    id: options.id ?? newId(),
    system,
    history: [...history],
    async ask(question, past = conversation.history) {
      const started = clock();
      const before = Array.isArray(past) ? past : [];
      const turn = before.filter((message) => message.role === "user").length + 1;
      const id = `${conversation.id}-${turn}`;
      const emit = (type, fields) => emitEvent(onEvent, id, type, fields);
      const asked = { role: "user", content: String(question) };
      emit("question", { question: asked.content, turn });
      let messages = [...before, asked];
      const attempts = [];
      let modelMs = 0;
      for (let attempt = 0; attempt <= maxCorrections; attempt += 1) {
        const call = clock();
        let text;
        try {
          text = await model({ system, messages });
        } catch (error) {
          emit("model_error", { attempt, message: String(error?.message ?? error).slice(0, 500) });
          throw error;
        }
        modelMs += since(call);
        if (typeof text !== "string") {
          throw new TypeError(`model must return the text of the model, not ${text === null ? "null" : typeof text}`);
        }
        const { html, reply } = extractHtml(text);
        let problems = [NO_HTML];
        let warnings = [];
        if (html !== null) {
          const result = check(html);
          problems = [...result.errors ?? [], ...(result.warnings ?? []).filter((warning) => strict.has(warning.code))];
          warnings = (result.warnings ?? []).filter((warning) => !strict.has(warning.code));
        }
        attempts.push({ text, html, reply, problems, warnings });
        emit("validation", { attempt, ok: !problems.length, errors: problems.map((problem) => problem.message) });
        if (!problems.length || attempt === maxCorrections) {
          break;
        }
        emit("correction", { attempt: attempt + 1, reason: html === null ? "no-html" : "validation", errors: problems.map((problem) => problem.message) });
        messages = [...messages, { role: "assistant", content: text }, { role: "user", content: correctionMessage(problems) }];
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
        history: [...before, asked, { role: "assistant", content: last.text }]
      };
      conversation.history = answer.history;
      emit("answer", { question: asked.content, ok: answer.ok, corrections: answer.corrections, html: answer.html, duration_ms: since(started), model_ms: modelMs });
      return answer;
    }
  };
  return conversation;
}

export {
  DEFAULT_INSTRUCTIONS,
  MODEL_WARNINGS,
  dictionaryText,
  systemPrompt,
  extractHtml,
  correctionMessage,
  createConversation
};
