// Render the outputs of a document from the answers of its plan: (html, answers) -> { files, report, results }.
// The same function in Node (bin/bi-components.mjs render, the Python executable) and in the browser (the output
// tabs), with a different drawer of PNG images. It sends nothing: the host delivers.
import { withViewDefaults } from './view_defaults.js';
import { parseTree, lineOf } from './tree.js';
import { readOutputs } from './select.js';
import { checkOutputs } from './check.js';
import { frozenState, componentRef, askedOutputs, languageOf } from './plan.js';
import { DashboardScriptError } from '../dashboard_script.js';
import { buildContent } from './content.js';
import { renderTeams } from './teams.js';
import { renderSlack } from './slack.js';
import { renderGoogleChat } from './google_chat.js';
import { renderEmail } from './email.js';
import { toEml } from './mime.js';
import { renderXlsx, XLSX_TYPE } from './xlsx_output.js';
import { chartPng } from './png.js';
import { applyDashboardScript, scriptPage } from './dashboard_script.js';
import { flatBlocks } from './content.js';
import { fillPlaceholders, shortPeriod, dayText, todayIn, dateTimeText } from './text.js';
import { fileName } from '../export.js';
import { LIMITS, scopeDocument } from './kinds.js';
import { checkAnswersFile } from './answers_file.js';
import { linksOf } from './links.js';
import { clip } from './escape.js';
import { msg } from '../i18n.js';

const encoder = new TextEncoder();
const json = (value) => encoder.encode(`${JSON.stringify(value, null, 2)}\n`);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// The oldest computed_at of the answers (a file may merge several runs)
function computedAt(answers) {
  const times = [answers?.computed_at, ...Object.values(answers?.answers || {}).map((answer) => answer?.computed_at)].filter(Boolean);
  return times.sort()[0] || null;
}

// What a message says first: a text of the host, or { by, scheduled, rights_of }, who sends it, in the language of the render
export function noteText(note, lang) {
  if (!note || typeof note === 'string') { return clip((note || '').trim(), 500); }
  const said = msg(note.scheduled ? 'output.scheduled_by' : 'output.sent_by', { name: note.by }, lang);
  return note.rights_of ? msg('output.rights_of', { note: said, name: note.rights_of }, lang) : said;
}

// answers: the file of the answers ({ contract, computed_at, as_of, state, answers, errors }), checked by
// checkAnswersFile
// options: { today, timezone, outputs, link, linkHosts, allowErrors, note (noteText), lang, now, png(block, options), bundle,
// defined (scopeDocument of kinds.js), runScript(code, input) (what runs the dashboard script), validate(html),
// scriptLinks ('text' in a preview: src/outputs/content.js) }
export async function renderOutputs(html, answers, options = {}) {
  checkAnswersFile(answers);
  const given = typeof html === 'string' ? parseTree(html) : html;
  const scope = { bundle: options.bundle, defined: options.defined };
  const page = scriptPage(given);
  const written = scopeDocument(withViewDefaults(given), scope);
  const source = typeof html === 'string' ? html : '';
  const timezone = options.timezone || answers.timezone || 'UTC';
  const today = options.today || answers.as_of || todayIn(timezone);
  if (!DATE.test(today)) {
    throw new Error(`today is a day, YYYY-MM-DD: got "${today}"`);
  }
  const now = options.now ? new Date(options.now) : new Date();
  const { state, selection } = frozenState(written, { today });
  const lang = options.lang || languageOf(written);
  const { root, missing } = await applyDashboardScript(written, { page, answers: answers.answers, errors: answers.errors, state, today, lang, run: options.runScript, validate: options.validate, scope });
  if (!root) {
    throw new DashboardScriptError(`The dashboard script asks ${missing.length === 1 ? 'a query that has' : `${missing.length} queries that have`} no answer (key ${missing.map((query) => query.key).join(', ')}): plan again with these answers, answer the queries it gives, until the plan is complete.`);
  }
  const writtenLinks = page ? linksOf(written) : null;
  const all = readOutputs(root);
  const asked = askedOutputs(all, options.outputs);
  const ref = componentRef(root);
  const at = computedAt(answers);
  const statics = checkOutputs(root);
  const period = selection.find((item) => item.kind === 'period')?.range || null;
  const png = options.png || ((block, pngOptions) => chartPng(block, pngOptions));

  const message = (output, problem) => ({
    output: output.name,
    level: problem.level,
    code: problem.code,
    tag: problem.tag ?? problem.node?.tag ?? null,
    ...(problem.attribute ? { attribute: problem.attribute } : {}),
    line: source && (problem.offset ?? problem.node?.offset) !== undefined ? lineOf(source, problem.offset ?? problem.node.offset) : null,
    ...(!source && (problem.offset ?? problem.node?.offset) !== undefined ? { offset: problem.offset ?? problem.node.offset } : {}),
    message: problem.message,
  });

  const files = [];
  const results = {};
  const reports = [];
  const done = new Map();

  async function renderOne(output) {
    if (done.has(output)) {
      return done.get(output);
    }
    const promise = (async () => {
      const messages = statics.filter((problem) => problem.output === output.name || (!problem.output && problem.level === 'error' && problem.code === 'output-required-filter')).map((problem) => message(output, problem));
      const content = buildContent(root, output, {
        answers: answers.answers || {},
        errors: answers.errors || {},
        state,
        selection,
        lang,
        timezone,
        computedAt: at,
        link: options.link || null,
        linkHosts: options.linkHosts || null,
        writtenLinks,
        scriptLinks: options.scriptLinks,
        ref,
        allowErrors: Boolean(options.allowErrors),
      });
      content.note = noteText(options.note, content.lang);
      content.renderedAt = dateTimeText(now.toISOString(), content.lang, content.timezone);
      messages.push(...content.problems.map((problem) => message(output, problem)));
      const fill = (template) => fillPlaceholders(template, { period: shortPeriod(period, content.lang), asOf: dayText(today, content.lang), title: content.title });
      const out = { id: output.id, kind: output.kind, name: output.name, title: content.title, files: [], verdicts: content.verdicts, size: null, limit: null };
      const failedStatic = messages.some((one) => one.level === 'error');
      const own = [];
      if (!failedStatic) {
        if (output.kind === 'teams') {
          const teams = renderTeams(content);
          own.push({ name: 'teams.json', type: 'application/json', bytes: json(teams.card) }, { name: 'teams.message.json', type: 'application/json', bytes: json(teams.payload) });
          messages.push(...teams.problems.map((problem) => message(output, problem)));
          Object.assign(out, { size: teams.size, limit: teams.limit });
          results[output.name] = { kind: 'teams', card: teams.card, payload: teams.payload, size: teams.size };
        }
        else if (output.kind === 'slack') {
          const slack = renderSlack(content, { text: output.attrs.text ? fill(output.attrs.text) : null });
          own.push({ name: 'slack.json', type: 'application/json', bytes: json(slack.payload) });
          messages.push(...slack.problems.map((problem) => message(output, problem)));
          Object.assign(out, { size: slack.size });
          results[output.name] = { kind: 'slack', card: slack.payload, payload: slack.payload, size: slack.size };
        }
        else if (output.kind === 'google_chat') {
          const chat = renderGoogleChat(content);
          own.push({ name: 'google_chat.json', type: 'application/json', bytes: json(chat.payload) });
          messages.push(...chat.problems.map((problem) => message(output, problem)));
          Object.assign(out, { size: chat.size, limit: LIMITS.googleChatBytes });
          results[output.name] = { kind: 'google_chat', card: chat.payload, payload: chat.payload, size: chat.size };
        }
        else if (output.kind === 'xlsx') {
          const base = fileName(fill(output.attrs['file-name'] || '') || content.title || output.id || 'data', 'xlsx');
          const xlsx = await renderXlsx(content);
          own.push({ name: base, type: XLSX_TYPE, bytes: xlsx.bytes });
          results[output.name] = { kind: 'xlsx', filename: base, sheets: xlsx.sheets, tables: xlsx.tables, size: xlsx.bytes.length };
          out.size = xlsx.bytes.length;
        }
        else if (output.kind === 'png') {
          const width = Number.parseInt(output.attrs.width, 10) || 1200;
          const charts = Array.from(flatBlocks(content.blocks)).filter((block) => block.type === 'chart');
          const named = fill(output.attrs['file-name'] || '');
          const pngs = [];
          for (const [index, block] of charts.entries()) {
            const drawn = await png(block, { width, locale: content.locale, title: true, dataAt: content.dataAt });
            const base = named ? (charts.length > 1 ? `${named}-${index + 1}` : named) : (block.id || block.title || `chart-${index + 1}`);
            let name = fileName(base, 'png');
            for (let n = 2; pngs.some((one) => one.filename === name); n += 1) {
              name = fileName(`${base}-${n}`, 'png');
            }
            const alt = [drawn.alt, content.selectionText, content.dataAt].filter(Boolean).join(' · ');
            pngs.push({ filename: name, bytes: drawn.bytes, alt, width: drawn.width, height: drawn.height });
            own.push({ name, type: 'image/png', bytes: drawn.bytes }, { name: name.replace(/\.png$/, '.alt.txt'), type: 'text/plain', bytes: encoder.encode(`${alt}\n`) });
          }
          results[output.name] = { kind: 'png', files: pngs.map(({ bytes, ...rest }) => ({ ...rest, size: bytes.length })) };
          results[output.name].images = pngs;
        }
        else if (output.kind === 'email') {
          // The files it attaches are rendered first (asked or not)
          const attachments = [];
          for (const id of (output.attrs.attach || '').split(/[\s,]+/).map((word) => word.replace(/^#/, '')).filter(Boolean)) {
            const target = all.find((one) => one.id === id);
            if (!target) {
              continue;
            }
            const attached = await renderOne(target);
            if (!attached.ok) {
              messages.push({ output: output.name, level: 'error', code: 'output-attach', tag: 'output-email', attribute: 'attach', line: null, message: `#${id} has an error: the email is not rendered without its attachment.` });
              continue;
            }
            const tables = results[target.name]?.tables;
            for (const file of attached.own.filter((one) => one.type !== 'text/plain')) {
              attachments.push({ filename: file.name, type: file.type, bytes: file.bytes, ...(file.type === XLSX_TYPE && tables ? { tables } : {}) });
            }
          }
          const subject = fill(output.attrs.subject || '') || content.title;
          const preheader = output.attrs.preheader ? fill(output.attrs.preheader) : undefined;
          const email = await renderEmail(content, {
            subject,
            preheader,
            attachments,
            png: (block, width) => png(block, { width, locale: content.locale, title: false, dataAt: content.dataAt }),
          });
          messages.push(...email.problems.map((problem) => message(output, problem)));
          if (!email.problems.some((problem) => problem.level === 'error')) {
            const eml = toEml(email, { date: now });
            own.push({ name: 'email.eml', type: 'message/rfc822', bytes: eml }, { name: 'email.html', type: 'text/html', bytes: encoder.encode(email.html) });
            for (const image of email.images) {
              own.push({ name: `email/${image.filename}`, type: 'image/png', bytes: image.bytes });
            }
          }
          Object.assign(out, { size: email.size, limit: LIMITS.emailHtml });
          results[output.name] = { kind: 'email', subject: email.subject, preheader: email.preheader, html: email.html, text: email.text, images: email.images, attachments: email.attachments };
        }
      }
      const ok = !messages.some((one) => one.level === 'error');
      out.ok = ok;
      out.messages = messages;
      out.files = ok ? own.map((file) => file.name) : [];
      return { ok, out, own: ok ? own : [], messages };
    })();
    done.set(output, promise);
    return promise;
  }

  for (const output of asked) {
    const result = await renderOne(output);
    reports.push(result.out);
    files.push(...result.own);
  }
  const ok = reports.every((one) => one.ok);
  const counts = (level) => reports.reduce((sum, one) => sum + one.verdicts.filter((verdict) => verdict.level === level).length, 0);
  const report = {
    ok,
    as_of: today,
    timezone,
    computed_at: at,
    rendered_at: now.toISOString(),
    verdicts: { passes: counts('pass'), simplified: counts('simplified'), refused: counts('refused') },
    outputs: reports,
    messages: reports.flatMap((one) => one.messages),
  };
  files.push({ name: 'report.json', type: 'application/json', bytes: json(report) });
  return { ok, files, report, results };
}
