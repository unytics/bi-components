// Evaluations: how well a model writes dashboards for real questions. The parts with no browser and no file
// system, for `npx bi-components eval` (bin/eval.mjs) and its tests:
//
//   const system = evalPrompt(template, { reference, dictionary, today });  // what the model reads
//   const html = extractDashboard(answer);                                  // the HTML of what it wrote
//   const { score, expected } = scoreQueries(testCase.expect, queries);     // the queries the page sent
//   const row = caseResult({ ... }); const table = markdownTable(summary(rows), rows);
//
// A case is checked on the queries its dashboard sends, never on the text of its HTML: two dashboards that
// ask the engine the same thing are the same answer, whatever their tags and attributes. See docs/reference/evals.md.
import { extractHtml } from './conversation.js';
import { elements, parseTree } from './outputs/tree.js';
import { checkOutputs } from './outputs/check.js';
import { KINDS } from './outputs/kinds.js';
import { readOutputs, selection, selected } from './outputs/select.js';
import { checkMarkdown } from './markdown_check.js';
import { MANIFEST } from './manifest.js';

// About four characters per token in English for an LLM tokenizer: an estimate, the same for every model.
export const CHARS_PER_TOKEN = 4;
export const approximateTokens = (text) => Math.ceil(String(text ?? '').length / CHARS_PER_TOKEN);

// The fields an expected query may give, and how each is read from a query the page sent.
// measures: every name given is in the query (a table may show more). dimensions: exactly these, in any order.
// The others: equal; a list means "one of these" (an ambiguous question accepts several answers).
// filtered: the dimensions that have a filter, whatever its values (a case made from logged events, whose
// values were not logged, or replaced by <name>).
export const EXPECT_FIELDS = ['measures', 'dimensions', 'time', 'comparison', 'period', 'filters', 'filtered', 'sort', 'limit', 'params', 'bins'];
const COMPARISONS = { year: 'yoy', month: 'mom', previous: 'prev_period' };

// The template of a set of cases: {{reference}}, {{dictionary}} and {{today}} are filled in.
export function evalPrompt(template, { reference = '', dictionary = '', today = '' } = {}) {
  return String(template)
    .replaceAll('{{reference}}', reference.trim())
    .replaceAll('{{dictionary}}', dictionary.trim())
    .replaceAll('{{today}}', today);
}

// What a model answered, as the HTML of a dashboard: the same rule as the conversation loop (extractHtml of
// src/conversation.js), '' when the answer has no HTML.
export function extractDashboard(answer) {
  return extractHtml(answer).html ?? '';
}

// A query of the page, in the words of an expected query.
export function describeSentQuery(spec) {
  const sort = spec.sort_by ? `${spec.sort_by} ${spec.sort_ascending ? 'asc' : 'desc'}` : null;
  return {
    mode: spec.mode || 'semantic',
    measures: spec.measures || [],
    dimensions: spec.dimensions || [],
    time: spec.date_granularity || null,
    comparison: spec.period_comparison_method || null,
    period: Array.isArray(spec.date_range) && spec.date_range.length === 2 ? `${spec.date_range[0]}..${spec.date_range[1]}` : null,
    filters: spec.filters || {},
    sort,
    limit: spec.limit ?? null,
    params: spec.params || {},
    bins: spec.bins || null,
  };
}

// A query of the page with only the fields it uses
export function compactQuery(spec) {
  const sent = describeSentQuery(spec);
  return Object.fromEntries(Object.entries(sent).filter(([key, value]) => (
    key !== 'mode' || value !== 'semantic') && value !== null && !(Array.isArray(value) && !value.length) && !(typeof value === 'object' && !Array.isArray(value) && !Object.keys(value).length)));
}

const list = (value) => (Array.isArray(value) ? value : [value]);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sameSet = (a, b) => a.length === b.length && a.every((item) => b.includes(item));
// A filter on one dimension: a value or a list (compared as a set of texts), or a condition
const filterValues = (value) => (value !== null && typeof value === 'object' && !Array.isArray(value) ? [JSON.stringify(value)] : list(value).map(String));

// A period "from..to" (or null: all the data) cut to the days that have data: "2026-01-01..2026-12-31" and
// "2026-01-01..2026-11-30" are the same question when the data ends on 2026-11-30.
export function clipPeriod(period, dataRange = null) {
  const [first, last] = dataRange || [null, null];
  if (period === null || period === undefined || period === 'all') {
    return first && last ? `${first}..${last}` : null;
  }
  let [from, to] = String(period).split('..');
  if (first && from < first) from = first;
  if (last && to > last) to = last;
  return `${from}..${to}`;
}

// Does one field of a query match what was expected? `expected` is the value of the case. `dataRange`: the first
// and last days of the data, to compare periods.
export function fieldMatches(field, expected, sent, { dataRange = null } = {}) {
  switch (field) {
    case 'period':
      return list(expected).some((period) => clipPeriod(period, dataRange) === clipPeriod(sent.period, dataRange));
    case 'measures':
      return list(expected).every((name) => sent.measures.includes(name));
    case 'dimensions':
      return sameSet(list(expected ?? []), sent.dimensions);
    case 'comparison': {
      const names = list(expected).map((name) => COMPARISONS[name] || name);
      return names.includes(sent.comparison);
    }
    case 'sort': {
      // "revenue" alone is "revenue desc", as in sort-by
      const normal = (value) => (value === null ? null : /\s(asc|desc)$/i.test(value) ? value.toLowerCase() : `${value} desc`);
      return list(expected).map(normal).includes(sent.sort?.toLowerCase() ?? null);
    }
    case 'filters':
      // Each dimension given has exactly these values; other filters of the query are not looked at
      return Object.entries(expected).every(([dimension, values]) => (
        values === null ? !(dimension in sent.filters) : dimension in sent.filters && sameSet(filterValues(values), filterValues(sent.filters[dimension]))
      ));
    case 'filtered':
      return list(expected).every((dimension) => dimension in sent.filters);
    case 'params':
      return Object.entries(expected).every(([name, value]) => same(sent.params[name], value));
    case 'bins':
      return same(expected, sent.bins);
    default:  // time, limit: a value, null for none, or a list of the values accepted
      return list(expected).some((value) => same(value, sent[field]));
  }
}

// How well one query of the page matches one expected query: the share of its fields that match. A query of
// other measures scores 0: a wrong figure in the right shape is not part of the answer.
export function matchQuery(expected, sent, context = {}) {
  const fields = EXPECT_FIELDS.filter((field) => field in expected);
  const missed = fields.filter((field) => !fieldMatches(field, expected[field], sent, context));
  if (missed.includes('measures')) {
    return { score: 0, missed };
  }
  return { score: fields.length ? (fields.length - missed.length) / fields.length : 1, missed };
}

// Every expected query against the queries the page sent: each gets the score of the query that matches
// it best (or of its best alternative, with anyOf). The score of the case is their mean: 1 when every expected
// query was sent.
export function scoreQueries(expect = {}, specs = [], context = {}) {
  const sent = specs.map(describeSentQuery);
  const expected = (expect.queries || []).map((item) => {
    const alternatives = item.anyOf || [item];
    // With no query at all, every field of the first alternative is missed
    let best = { score: 0, missed: EXPECT_FIELDS.filter((field) => field in alternatives[0]), query: null, alternative: 0 };
    let found = false;
    alternatives.forEach((alternative, index) => {
      for (const query of sent) {
        const { score, missed } = matchQuery(alternative, query, context);
        if (!found || score > best.score) {
          best = { score, missed, query, alternative: index };
          found = true;
        }
      }
    });
    return { label: item.label || describeExpected(alternatives[best.alternative]), ...best };
  });
  const score = expected.length ? expected.reduce((total, item) => total + item.score, 0) / expected.length : 1;
  return { score, expected };
}

// The fields an expected output may give (expect.outputs): its kind, the kinds of the files an email attaches,
// the tags it must leave out.
export const OUTPUT_FIELDS = ['kind', 'attach', 'without'];

// Every expected output against the output tags of the page, read from its HTML (an output is never rendered by
// the eval): each scores the share of its checks that pass. The checks: the output is declared, the validator
// finds no error in it (a component the channel refuses, a selector that selects nothing...), each kind of `attach`
// is attached, each tag of `without` is left out of what it takes.
export function scoreOutputs(expect = {}, html = '') {
  const wanted = expect.outputs || [];
  if (!wanted.length) {
    return { score: 1, expected: [] };
  }
  const root = parseTree(String(html ?? ''));
  const outputs = readOutputs(root);
  const problems = checkOutputs(root).filter((problem) => problem.level === 'error');
  const expected = wanted.map((item) => {
    const attach = list(item.attach ?? []);
    const without = list(item.without ?? []);
    const checks = ['declared', 'accepted', ...attach.map((kind) => `attach ${kind}`), ...without.map((tag) => `without ${tag}`)];
    const label = [`output ${item.kind}`, ...(attach.length ? [`attach ${attach.join(', ')}`] : []), ...(without.length ? [`without ${without.join(', ')}`] : [])].join(' ');
    let best = { score: 0, missed: checks };
    for (const output of outputs.filter((current) => current.kind === item.kind)) {
      const missed = [];
      if (problems.some((problem) => problem.output === output.name)) {
        missed.push('accepted');
      }
      const ids = String(output.attrs.attach ?? '').split(/[\s,]+/).filter((word) => word.startsWith('#')).map((word) => word.slice(1));
      const attached = new Set(outputs.filter((current) => current.id && ids.includes(current.id)).map((current) => current.kind));
      missed.push(...attach.filter((kind) => !attached.has(kind)).map((kind) => `attach ${kind}`));
      const taken = new Set(Array.from(selected(selection(root, output).nodes, output)).map((node) => node.tag));
      missed.push(...without.filter((tag) => taken.has(tag)).map((tag) => `without ${tag}`));
      const score = (checks.length - missed.length) / checks.length;
      if (score > best.score) {
        best = { score, missed };
      }
    }
    return { label: item.label || label, ...best };
  });
  return { score: expected.reduce((total, item) => total + item.score, 0) / expected.length, expected };
}

// The fields of expect.markdown: the commentary a right answer writes
export const MARKDOWN_FIELDS = ['values', 'typedFigures'];

// The commentary expected (expect.markdown), read from the HTML: a <bi-markdown> the validator accepts, a <bi-value>
// in it for each value given (its measure, and its compare when given), and at most `typedFigures` figures typed by
// hand in its text (markdown-figure). One expected item, scored as the share of its checks that pass.
export function scoreMarkdown(expect = {}, html = '') {
  const wanted = expect.markdown;
  if (!wanted) {
    return { score: 1, expected: [] };
  }
  const root = parseTree(String(html ?? ''));
  const blocks = Array.from(elements(root)).filter((node) => node.tag === 'bi-markdown');
  const values = blocks.flatMap((block) => block.children.filter((child) => child.tag === 'bi-value'));
  const problems = blocks.length ? checkMarkdown(root, String(html), { manifest: MANIFEST, figures: true }) : [];
  const errors = problems.filter((problem) => problem.level === 'error');
  const typed = problems.filter((problem) => problem.code === 'markdown-figure').length;
  const checks = [];
  const missed = [];
  const add = (name, ok) => {
    checks.push(name);
    if (!ok) {
      missed.push(name);
    }
  };
  add('bi-markdown', blocks.length > 0 && !errors.length);
  for (const item of list(wanted.values ?? [])) {
    const name = `bi-value ${item.measure}${item.compare ? ` compare ${item.compare}` : ''}`;
    add(name, values.some((node) => (node.attrs.measure || '').trim() === item.measure && (!item.compare || list(item.compare).includes((node.attrs.compare ?? '').trim() || true))));
  }
  if (wanted.typedFigures !== undefined) {
    add(`at most ${wanted.typedFigures} typed figure${wanted.typedFigures === 1 ? '' : 's'}`, typed <= wanted.typedFigures);
  }
  const label = wanted.label || `commentary with ${list(wanted.values ?? []).map((item) => item.measure).join(', ') || 'text'}`;
  return { score: (checks.length - missed.length) / checks.length, expected: [{ label, score: (checks.length - missed.length) / checks.length, missed }] };
}

// "revenue by country, compare yoy": an expected query in a few words, for the reports
export function describeExpected(expected) {
  const parts = [list(expected.measures ?? []).join(', ') || '(any measure)'];
  if (expected.dimensions?.length) parts.push(`by ${list(expected.dimensions).join(', ')}`);
  if (expected.time) parts.push(`per ${list(expected.time).join('|')}`);
  if (expected.comparison) parts.push(`compare ${list(expected.comparison).join('|')}`);
  if (expected.period !== undefined) parts.push(`period ${list(expected.period).map((period) => period ?? 'all').join('|')}`);
  if (expected.filters) parts.push(`where ${Object.entries(expected.filters).map(([name, value]) => `${name}=${list(value).join('|')}`).join(' and ')}`);
  if (expected.filtered) parts.push(`filtered on ${list(expected.filtered).join(', ')}`);
  if (expected.sort) parts.push(`sort ${list(expected.sort).join('|')}`);
  if (expected.limit !== undefined) parts.push(`limit ${list(expected.limit).join('|')}`);
  if (expected.params) parts.push(`params ${JSON.stringify(expected.params)}`);
  return parts.join(' ');
}

// Checks a case as written by hand: an error here is a mistake in the set, not in a model.
export function checkCase(testCase) {
  const problems = [];
  const where = `case ${testCase?.id ?? '(no id)'}`;
  if (!testCase || typeof testCase !== 'object') {
    return [`${where}: a case is an object`];
  }
  if (typeof testCase.id !== 'string' || !/^[\w.-]+$/.test(testCase.id)) {
    problems.push(`${where}: id is a word of letters, digits, -, _ or . (it names the file of its answer)`);
  }
  if (typeof testCase.question !== 'string' || !testCase.question.trim()) {
    problems.push(`${where}: question is a text`);
  }
  const queries = testCase.expect?.queries;
  if (!Array.isArray(queries) || !queries.length) {
    problems.push(`${where}: expect.queries is a list of the queries a right answer sends`);
  }
  const markdown = testCase.expect?.markdown;
  if (markdown !== undefined) {
    const unknown = Object.keys(markdown || {}).filter((key) => !MARKDOWN_FIELDS.includes(key) && key !== 'label');
    if (!markdown || typeof markdown !== 'object' || Array.isArray(markdown)) {
      problems.push(`${where}: expect.markdown is an object: { "values": [{ "measure": "revenue" }], "typedFigures": 0 }`);
    }
    else if (unknown.length) {
      problems.push(`${where}, expect.markdown: unknown field ${unknown.join(', ')}. The fields are: ${MARKDOWN_FIELDS.join(', ')}`);
    }
    else if (markdown.values !== undefined && (!Array.isArray(markdown.values) || markdown.values.some((item) => typeof item?.measure !== 'string'))) {
      problems.push(`${where}, expect.markdown: values is a list of { "measure", "compare" }`);
    }
  }
  const outputs = testCase.expect?.outputs;
  if (outputs !== undefined && (!Array.isArray(outputs) || !outputs.length)) {
    problems.push(`${where}: expect.outputs is a list of the outputs a right answer declares`);
  }
  for (const [index, item] of (Array.isArray(outputs) ? outputs : []).entries()) {
    const unknown = Object.keys(item || {}).filter((key) => !OUTPUT_FIELDS.includes(key) && key !== 'label');
    if (unknown.length) {
      problems.push(`${where}, expected output ${index + 1}: unknown field ${unknown.join(', ')}. The fields are: ${OUTPUT_FIELDS.join(', ')}`);
    }
    if (!KINDS.includes(item?.kind)) {
      problems.push(`${where}, expected output ${index + 1}: kind is one of ${KINDS.join(', ')}`);
    }
  }
  for (const [index, item] of (Array.isArray(queries) ? queries : []).entries()) {
    for (const alternative of item?.anyOf || [item]) {
      const unknown = Object.keys(alternative || {}).filter((key) => !EXPECT_FIELDS.includes(key) && key !== 'label' && key !== 'anyOf');
      if (unknown.length) {
        problems.push(`${where}, expected query ${index + 1}: unknown field ${unknown.join(', ')}. The fields are: ${EXPECT_FIELDS.join(', ')}`);
      }
      if (!EXPECT_FIELDS.some((field) => field in (alternative || {}))) {
        problems.push(`${where}, expected query ${index + 1}: no field to check`);
      }
    }
  }
  return problems;
}

// The line of a case in the results. `rendered`: false when the dashboard was not rendered (no correctness then).
// `answerError`: why there is no answer (the command failed).
export function caseResult({ testCase, html, prompt, answer, validation, queries = [], refused = [], renderErrors = [], dataRange = null, rendered = true, answerError = null }) {
  const byQueries = scoreQueries(testCase.expect, queries, { dataRange });
  const byOutputs = scoreOutputs(testCase.expect, html);
  const byMarkdown = scoreMarkdown(testCase.expect, html);
  // One mean over the expected queries, outputs and commentary: a case with neither scores as before
  const expected = [...byQueries.expected, ...byOutputs.expected, ...byMarkdown.expected];
  const score = expected.length ? expected.reduce((total, item) => total + item.score, 0) / expected.length : 1;
  const scored = rendered || !html;  // a case with no answer scores 0, rendered or not
  return {
    id: testCase.id,
    lang: testCase.lang || null,
    level: testCase.level || null,
    question: testCase.question,
    answered: Boolean(html),
    ...(answerError ? { answer_error: answerError } : {}),
    valid: validation ? validation.errors.length === 0 : false,
    errors: validation ? validation.errors.map(({ code, message, line }) => ({ code, message, line })) : [],
    warnings: validation ? validation.warnings.length : 0,
    rendered: Boolean(rendered && html),
    correctness: scored ? Math.round(score * 1000) / 1000 : null,
    correct: scored ? score === 1 : null,
    expected: scored ? expected.map(({ label, score: itemScore, missed }) => ({ label, score: Math.round(itemScore * 1000) / 1000, missed })) : [],
    queries: queries.length,
    // What the page asked, in the words of the cases: to write the expected queries of a new case
    sent: queries.map(compactQuery),
    refused,
    render_errors: renderErrors,
    prompt_chars: String(prompt ?? '').length,
    answer_chars: String(answer ?? '').length,
    prompt_tokens: approximateTokens(prompt),
    answer_tokens: approximateTokens(answer),
  };
}

const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);
const round = (value) => Math.round(value * 1000) / 1000;

// The figures of a run, overall and by language and level. Correctness and rendering are null in a run that
// rendered nothing (--no-render).
export function summary(results, { model = '', set = '' } = {}) {
  const figures = (rows) => {
    const rendered = rows.some((row) => row.rendered);
    return {
      cases: rows.length,
      valid: rows.filter((row) => row.valid).length,
      correct: rendered ? rows.filter((row) => row.correct).length : null,
      correctness: rendered ? round(mean(rows.map((row) => row.correctness ?? 0))) : null,
      rendered_without_error: rendered ? rows.filter((row) => row.rendered && !row.refused.length && !row.render_errors.length).length : null,
      prompt_tokens: Math.round(mean(rows.map((row) => row.prompt_tokens))),
      answer_tokens: Math.round(mean(rows.map((row) => row.answer_tokens))),
    };
  };
  const groups = (key) => Object.fromEntries(Array.from(new Set(results.map((row) => row[key]).filter(Boolean))).sort().map((value) => [value, figures(results.filter((row) => row[key] === value))]));
  return { model, set, ...figures(results), by_lang: groups('lang'), by_level: groups('level') };
}

const percent = (part, whole) => (part === null ? '-' : `${part} (${whole ? Math.round((100 * part) / whole) : 0} %)`);
const decimal = (value) => (value === null || value === undefined ? '-' : value.toFixed(2));

// One table per model, in Markdown: the summary, then one line per case
export function markdownTable(total, results) {
  // align: one letter per column, l or r
  const head = (align, rows) => [
    `| ${rows[0].join(' | ')} |`,
    `|${[...align].map((side) => (side === 'r' ? '---:' : '---')).join('|')}|`,
    ...rows.slice(1).map((row) => `| ${row.map((cell) => String(cell ?? '-').replace(/\|/g, '\\|')).join(' | ')} |`),
  ];
  const line = (label, figures) => [
    label, figures.cases, percent(figures.valid, figures.cases), percent(figures.correct, figures.cases),
    decimal(figures.correctness), figures.rendered_without_error, figures.prompt_tokens, figures.answer_tokens,
  ];
  const lines = [
    `### ${total.model || 'Model'}${total.set ? ` on ${total.set}` : ''}`,
    '',
    ...head('lrrrrrrr', [
      ['', 'Cases', 'Valid', 'Correct', 'Correctness', 'Rendered with no error', 'Prompt tokens', 'Answer tokens'],
      line('All', total),
      ...Object.entries(total.by_lang).map(([lang, figures]) => line(lang.toUpperCase(), figures)),
      ...Object.entries(total.by_level).map(([level, figures]) => line(level, figures)),
    ]),
    '',
    'Valid: no validator error. Correct: every expected query sent (and every expected output declared). Correctness: the mean share of the expected queries and outputs found, partial matches counted. Tokens: the characters divided by 4, an estimate.',
    '',
    ...head('llrl', [
      ['Case', 'Valid', 'Correctness', 'Missed'],
      ...results.map((row) => [
        row.id,
        row.answered ? (row.valid ? 'yes' : `no (${Array.from(new Set(row.errors.map((error) => error.code))).join(', ')})`) : 'no answer',
        decimal(row.correctness),
        row.expected.filter((item) => item.score < 1).map((item) => `${item.label}${item.missed?.length ? ` [${item.missed.join(', ')}]` : ''}`).join('; '),
      ]),
    ]),
  ];
  return `${lines.join('\n')}\n`;
}

// Compared with an earlier run on the same answers: the cases that were valid and are not anymore (a change of the
// grammar or of the validator broke an answer that worked), and those whose correctness went down.
export function regressions(baseline, results) {
  const before = new Map((baseline?.results || []).map((row) => [row.id, row]));
  const invalid = [];
  const lower = [];
  for (const row of results) {
    const previous = before.get(row.id);
    if (!previous) {
      continue;
    }
    if (previous.valid && !row.valid) {
      invalid.push({ id: row.id, errors: row.errors });
    }
    if (typeof row.correctness === 'number' && typeof previous.correctness === 'number' && row.correctness < previous.correctness) {
      lower.push({ id: row.id, before: previous.correctness, after: row.correctness });
    }
  }
  return { invalid, lower };
}
