import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { MESSAGES, languageOf, localeOf, msg, setMessages } from '../src/i18n.js';
import { definitionOf } from '../src/registry.js';
import '../src/components/declarations.js';

const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

test('dictionary: every key of English is in French, and the other way round, with the same {parameters}', () => {
  const languages = Object.keys(MESSAGES);
  assert.deepEqual(languages.sort(), ['en', 'fr']);
  for (const lang of languages) {
    for (const other of languages) {
      const missing = Object.keys(MESSAGES[lang]).filter((key) => !Object.hasOwn(MESSAGES[other], key));
      assert.deepEqual(missing, [], `keys of ${lang} missing in ${other}`);
    }
  }
  for (const [key, text] of Object.entries(MESSAGES.en)) {
    assert.equal(typeof text, 'string', key);
    assert.ok(text.trim(), `${key} is empty in English`);
    assert.ok(MESSAGES.fr[key].trim(), `${key} is empty in French`);
    assert.deepEqual(placeholders(MESSAGES.fr[key]), placeholders(text), `${key}: the same parameters in both languages`);
  }
});

test('dictionary: every key the code asks for exists', () => {
  const files = ['src', 'src/components', 'src/connectors'].flatMap((folder) => readdirSync(new URL(`../${folder}/`, import.meta.url))
    .filter((name) => name.endsWith('.js')).map((name) => `${folder}/${name}`));
  const asked = new Set();
  for (const file of files) {
    const code = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    for (const match of code.matchAll(/\bmsg\(\s*'([\w.-]+)'/g)) {
      asked.add(match[1]);
    }
  }
  assert.ok(asked.size > 40, `found ${asked.size} keys`);
  const unknown = [...asked].filter((key) => !Object.hasOwn(MESSAGES.en, key));
  assert.deepEqual(unknown, []);
  // Keys made from a word: the presets. The name of each chart is in its definition (describe.name), in both languages.
  for (const preset of ['all', 'today', 'yesterday', 'wtd', 'last_week', 'mtd', 'last_month', 'qtd', 'last_quarter', 'ytd', 'last_year']) {
    assert.ok(Object.hasOwn(MESSAGES.en, `period.${preset}`), preset);
  }
  for (const tag of ['bar-chart', 'line-chart', 'area-chart', 'pie-chart', 'doughnut-chart', 'scatter-chart', 'histogram-chart', 'heatmap-chart', 'funnel-chart', 'waterfall-chart']) {
    const name = definitionOf(tag)?.describe?.name;
    assert.ok(name?.en && name?.fr, tag);
  }
});

test('msg: the language, its parameters, and a key missing in a language taken from the next one', () => {
  assert.equal(msg('table.total', {}, 'en'), 'Total');
  assert.equal(msg('state.empty', {}, 'fr'), 'Aucune donnée');
  assert.equal(msg('state.empty', {}, 'fr-CA'), 'Aucune donnée');
  assert.equal(msg('state.empty', {}, 'FR_be'), 'Aucune donnée');
  assert.equal(msg('state.empty', {}, 'de'), 'No data');
  assert.equal(msg('state.empty', {}, ''), 'No data');
  assert.equal(msg('period.days', { n: 30 }, 'fr'), '30 derniers jours');
  assert.equal(msg('table.range', { from: 1, to: 20, total: 135 }, 'en'), '1–20 of 135');
  // A parameter not given stays as it is written; a key no language has is the key
  assert.equal(msg('state.waiting', {}, 'en'), 'Choose {label} to see the data');
  assert.equal(msg('no.such.key', {}, 'fr'), 'no.such.key');
});

test('setMessages: some keys of a language, or a new language; the others stay', () => {
  setMessages('fr', { 'table.search': 'Chercher' });
  assert.equal(msg('table.search', {}, 'fr'), 'Chercher');
  assert.equal(msg('table.search', {}, 'fr-CH'), 'Chercher');
  assert.equal(msg('table.total', {}, 'fr'), 'Total');
  assert.equal(msg('table.search', {}, 'en'), 'Search');
  setMessages('de', { 'state.empty': 'Keine Daten' });
  assert.equal(msg('state.empty', {}, 'de-AT'), 'Keine Daten');
  assert.equal(msg('table.total', {}, 'de'), 'Total');
  setMessages('fr-CA', { 'filter.all': 'Toutes' });
  assert.equal(msg('filter.all', {}, 'fr-CA'), 'Toutes');
  assert.equal(msg('filter.all', {}, 'fr'), 'Tous');
  assert.throws(() => setMessages('', {}), TypeError);
  assert.throws(() => setMessages('fr', null), TypeError);
});

test('variables.messages: the texts a Host gives win over the shipped ones', () => {
  globalThis.dashboard = { variables: { messages: { FR: { 'state.empty': 'Rien à montrer' } }, locale: 'de-CH' } };
  try {
    assert.equal(msg('state.empty', {}, 'fr'), 'Rien à montrer');
    assert.equal(msg('state.empty', {}, 'en'), 'No data');
    assert.equal(localeOf(null), 'de-CH');
  }
  finally {
    delete globalThis.dashboard;
  }
});

test('languageOf: the lang of the element or of a parent, else of the page, else English', () => {
  const element = (lang) => ({ closest: () => (lang === undefined ? null : { getAttribute: () => lang }) });
  assert.equal(languageOf(element('fr')), 'fr');
  assert.equal(languageOf(element(undefined)), 'en');
  assert.equal(languageOf(null), 'en');
  globalThis.document = { documentElement: { lang: 'fr-FR' } };
  try {
    assert.equal(languageOf(element(undefined)), 'fr-FR');
    assert.equal(languageOf(element('en')), 'en');
    assert.equal(msg('filter.all'), 'Tous');
    assert.equal(localeOf(element('en-GB')), 'en-GB');
  }
  finally {
    delete globalThis.document;
  }
});
