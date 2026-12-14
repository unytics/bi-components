// What the grammar costs and who writes it: for each tag and attribute, its size in the reference of a model
// (componentsReference), how often the docs, the recorded evaluation answers and the recorded dashboards of the
// playground write it, and the validator errors on those dashboards. The figures behind the grammar reduction of 1.8.0 (CHANGELOG).
//
//   node scripts/grammar_usage.mjs            # a Markdown report
//   node scripts/grammar_usage.mjs --json     # the same figures as JSON
//
// It reads text and runs nothing: tags are found with a regular expression, as written (a tag in a Python string
// or a JavaScript template counts as one in an HTML file).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MANIFEST, componentsReference } from '../src/manifest.js';
import { validateDashboard } from '../src/validate.js';
import { measuresCapabilities, measuresDictionary } from '../src/measures.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');

function walk(dir, keep, skip = []) {
  const files = [];
  for (const name of readdirSync(path.join(ROOT, dir))) {
    const file = path.join(dir, name);
    if (skip.includes(file)) {
      continue;
    }
    const stat = statSync(path.join(ROOT, file));
    if (stat.isDirectory()) {
      files.push(...walk(file, keep, skip));
    }
    else if (keep(file)) {
      files.push(file);
    }
  }
  return files;
}

// ------------------------------------------------------------------ corpora
// Each corpus: dashboards { name, html, validate } (validate: the options of validateDashboard, or null when the
// text is not a whole dashboard), counted the same way.
const SKIPPED_DOCS = ['docs/dist', 'docs/src', 'docs/schema', 'docs/examples/server/record.py', 'docs/examples/server/data'];
const docFiles = walk('docs', (file) => /\.(md|html|js|mjs|py)$/.test(file), SKIPPED_DOCS);
const docs = [];
for (const file of docFiles) {
  const text = read(file);
  if (file.endsWith('.md')) {
    // The ```html blocks are dashboards (or parts of one); the rest of the page is counted, not validated
    const blocks = [...text.matchAll(/```html\n([\s\S]*?)```/g)].map((match) => match[1]);
    blocks.forEach((html, index) => docs.push({ name: `${file}#${index + 1}`, html, validate: { setup: 'page' } }));
    docs.push({ name: file, html: text.replace(/```html\n[\s\S]*?```/g, ''), validate: null });
  }
  else {
    docs.push({ name: file, html: text, validate: file.endsWith('.html') ? { setup: 'page' } : null });
  }
}

const measures = JSON.parse(read('docs/examples/data/measures.json'));
const evalOptions = { setup: 'sandbox', dictionary: measuresDictionary(measures), capabilities: measuresCapabilities(measures) };
const answers = (run) => walk(`evals/answers/${run}`, (file) => file.endsWith('.html'))
  .map((file) => ({ name: file, html: read(file), validate: evalOptions }));
const reference = answers('reference-run');
const blind = answers('blind-run');

// The recorded conversations of the playground (docs/examples/server/data, written by record.py): each version of
// each artifact, and each frozen visual, without the rows the server wrote in it
const RECORDED = 'docs/examples/server/data';
const playground = [
  ...walk(`${RECORDED}/artifacts`, (file) => /\/\d+\.json$/.test(file)).map((file) => {
    const saved = JSON.parse(read(file));
    return { name: `${saved.title} v${saved.version}`, html: saved.html, validate: { setup: 'sandbox' } };
  }),
  ...walk(`${RECORDED}/conversations`, (file) => /\/[a-z0-9][a-z0-9_-]*\.json$/.test(file)).flatMap((file) => JSON.parse(read(file)).messages
    .flatMap((message) => message.parts || []).filter((part) => part.type === 'visual')
    .map((part) => ({ name: part.title, html: part.html.replace(/<script type="application\/json" data-bi-state[\s\S]*?<\/script>/g, ''), validate: { setup: 'sandbox' } }))),
];

const CORPORA = { docs, 'reference-run': reference, 'blind-run': blind, playground };

// ------------------------------------------------------------------ tags written
const TAGS = Object.keys(MANIFEST.tags);
const TAG = new RegExp(`<(${TAGS.join('|')})((?:\\s+[^\\s=>/]+(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+))?)*)\\s*/?>`, 'g');
const ATTRIBUTE = /([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

function written(html) {
  return [...html.matchAll(TAG)].map(([, tag, attributes]) => ({
    tag,
    attributes: Object.fromEntries([...attributes.matchAll(ATTRIBUTE)].map(([, name, a, b, c]) => [name, a ?? b ?? c ?? ''])),
  }));
}

// The small languages inside values: counted apart, as each is a candidate of its own
const FORMS = {
  'format: rules (good/bad/warn)': (tag, attrs) => /(^|:)(good|bad|warn)\s*(<=|>=|<|>|=)/.test(attrs.format || ''),
  'format: line/right on a chart': (tag, attrs) => tag.endsWith('-chart') && /:(line|right)\b/.test(attrs.format || ''),
  'format: bar/heatmap/delta/sparkline in a table': (tag, attrs) => tag === 'data-table' && /:(bar|heatmap|delta|sparkline)\b/.test(attrs.format || ''),
  'format: a width in a table': (tag, attrs) => tag === 'data-table' && /:\d+(\.\d+)?(em|px|rem|ch|%)/.test(attrs.format || ''),
  'format: spreadsheet pattern': (tag, attrs) => /[#0],?[#0]/.test(attrs.format || ''),
  'format: currency:XXX': (tag, attrs) => /currency:[A-Z]{3}/.test(attrs.format || ''),
  'axis: right group': (tag, attrs) => /right/.test(attrs.axis || ''),
  'axis: log': (tag, attrs) => /log/.test(attrs.axis || ''),
  'reference: band a..b': (tag, attrs) => /\.\./.test(attrs.reference || ''),
  'annotations: band a..b': (tag, attrs) => /\.\./.test(attrs.annotations || ''),
  'colors: by series (name:color)': (tag, attrs) => /[^\s,]:\s*(#|var|[a-z])/.test(attrs.colors || ''),
  'target: with a name': (tag, attrs) => /:/.test(attrs.target || ''),
  'presets: with a label': (tag, attrs) => /:/.test(attrs.presets || ''),
  'choices: with labels': (tag, attrs) => /:/.test(attrs.choices || ''),
  'stacked="percent"': (tag, attrs) => attrs.stacked === 'percent',
  'time="auto" or compare="auto" or sparkline="auto"': (tag, attrs) => ['time', 'compare', 'sparkline'].some((name) => attrs[name] === 'auto'),
};

function count(corpus) {
  const tags = {};
  const attributes = {};  // "tag attribute" and "* attribute"
  const forms = {};
  for (const { html } of corpus) {
    for (const { tag, attributes: attrs } of written(html)) {
      tags[tag] = (tags[tag] || 0) + 1;
      for (const name of Object.keys(attrs)) {
        attributes[`${tag} ${name}`] = (attributes[`${tag} ${name}`] || 0) + 1;
        attributes[`* ${name}`] = (attributes[`* ${name}`] || 0) + 1;
      }
      for (const [form, test] of Object.entries(FORMS)) {
        if (test(tag, attrs)) {
          forms[form] = (forms[form] || 0) + 1;
        }
      }
    }
  }
  return { tags, attributes, forms };
}

function problems(corpus) {
  const found = [];
  for (const { name, html, validate } of corpus) {
    if (!validate) {
      continue;
    }
    const { errors } = validateDashboard(html, validate);
    for (const error of errors) {
      found.push({ file: name, code: error.code, tag: error.tag, attribute: error.attribute, message: error.message });
    }
  }
  return found;
}

// ------------------------------------------------------------------ the reference
const text = componentsReference(MANIFEST);
// The reference the public evaluations give a model: without what their engine of named measures and the
// sandboxed frame refuse
const evalText = componentsReference(MANIFEST, { capabilities: evalOptions.capabilities, setup: 'sandbox' });
const lines = text.split('\n');
// The characters of each attribute: its lines (- name: ...), and its name in the lists of shared attributes
function referenceSize(name) {
  const own = lines.filter((line) => line.startsWith(`- ${name}:`) || line.startsWith(`- ${name} (`));
  const listed = lines.filter((line) => line.startsWith('Shared attributes:') && !line.includes(' as <'))
    .reduce((total, line) => total + (line.slice('Shared attributes: '.length, -1).split(', ').includes(name) ? name.length + 2 : 0), 0);
  return { lines: own.length, chars: own.reduce((total, line) => total + line.length + 1, 0) + listed };
}
// The characters of each tag: its example, its summary, its list of shared attributes and its own lines
function tagSize(name) {
  const start = lines.findIndex((line, index) => line.startsWith(`<${name}>:`) && index > 0) - 1;
  let end = start + 2;
  while (end < lines.length && lines[end] !== '' ) {
    end += 1;
  }
  return lines.slice(start, end).reduce((total, line) => total + line.length + 1, 0);
}

const counts = Object.fromEntries(Object.entries(CORPORA).map(([key, corpus]) => [key, count(corpus)]));
const errors = Object.fromEntries(Object.entries(CORPORA).map(([key, corpus]) => [key, problems(corpus)]));
const attributeNames = [...new Set(Object.values(MANIFEST.tags).flatMap((tag) => Object.entries(tag.attributes).filter(([, a]) => !a.internal).map(([name]) => name)))];

const report = {
  reference: { chars: text.length, tokens: Math.ceil(text.length / 4), evals: evalText.length },
  dashboards: Object.fromEntries(Object.entries(CORPORA).map(([key, corpus]) => [key, corpus.length])),
  tags: TAGS.map((tag) => ({ tag, chars: tagSize(tag), ...Object.fromEntries(Object.keys(CORPORA).map((key) => [key, counts[key].tags[tag] || 0])) })),
  attributes: attributeNames.map((name) => ({
    attribute: name,
    tags: TAGS.filter((tag) => MANIFEST.tags[tag].attributes[name] && !MANIFEST.tags[tag].attributes[name].internal).length,
    ...referenceSize(name),
    ...Object.fromEntries(Object.keys(CORPORA).map((key) => [key, counts[key].attributes[`* ${name}`] || 0])),
  })),
  // Per tag: the attributes that no recorded answer writes, and at most two places of the docs
  rare: Object.entries(MANIFEST.tags).flatMap(([tag, definition]) => Object.entries(definition.attributes)
    .filter(([, attribute]) => !attribute.internal)
    .map(([name]) => ({ tag, attribute: name, ...Object.fromEntries(Object.keys(CORPORA).map((key) => [key, counts[key].attributes[`${tag} ${name}`] || 0])) }))
    .filter((row) => row['reference-run'] + row['blind-run'] + row.playground === 0 && row.docs <= 2)),
  forms: Object.keys(FORMS).map((form) => ({ form, ...Object.fromEntries(Object.keys(CORPORA).map((key) => [key, counts[key].forms[form] || 0])) })),
  errors,
};

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(report, null, 2));
}
else {
  const keys = Object.keys(CORPORA);
  const out = [`Reference: ${report.reference.chars} characters (~${report.reference.tokens} tokens); ${report.reference.evals} in the evaluations (an engine of named measures).`, '',
    `Texts read: ${keys.map((key) => `${key} ${report.dashboards[key]}`).join(', ')}.`, '',
    `| Tag | Chars | ${keys.join(' | ')} |`, `|---|---:|${keys.map(() => '---:').join('|')}|`,
    ...report.tags.map((row) => `| \`<${row.tag}>\` | ${row.chars} | ${keys.map((key) => row[key]).join(' | ')} |`), '',
    `| Attribute | Tags | Chars | ${keys.join(' | ')} |`, `|---|---:|---:|${keys.map(() => '---:').join('|')}|`,
    ...[...report.attributes].sort((a, b) => b.chars - a.chars).map((row) => `| \`${row.attribute}\` | ${row.tags} | ${row.chars} | ${keys.map((key) => row[key]).join(' | ')} |`), '',
    `| Form | ${keys.join(' | ')} |`, `|---|${keys.map(() => '---:').join('|')}|`,
    ...report.forms.map((row) => `| ${row.form} | ${keys.map((key) => row[key]).join(' | ')} |`), '',
    'Written by no recorded answer and at most twice in the docs, per tag:', '',
    ...Object.entries(Object.groupBy(report.rare, (row) => row.tag)).map(([tag, rows]) => `- \`<${tag}>\`: ${rows.map((row) => `${row.attribute}${row.docs ? ` (${row.docs})` : ''}`).join(', ')}`), '',
    'Validator errors:', '',
    ...keys.flatMap((key) => errors[key].map((error) => `- ${key}: ${error.file}: ${error.code} <${error.tag}>${error.attribute ? ` ${error.attribute}` : ''}: ${error.message}`)),
    ...(keys.every((key) => !errors[key].length) ? ['None.'] : []),
  ];
  console.log(out.join('\n'));
}

