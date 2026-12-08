// A file of measures, read in JavaScript: the dictionary of the validator, and the text a model reads.
//
//   import { measuresDictionary, measuresText } from 'bi-components/src/measures.js';
//   validateDashboard(html, { dictionary: measuresDictionary(model) });
//
// `model` is the JSON of a file of measures (docs/guides/measures.md). JavaScript reads no YAML:
// `python -m bi_components measures measures.yaml --json` writes the JSON of a YAML file, and checks it.
// The Python package (python/src/bi_components/measures.py) writes the same dictionary and the same text:
// the cases of tests/fixtures/measures.json run in both languages. Pure: no DOM, no import.

function checkShape(model) {
  if (typeof model !== 'object' || model === null || Array.isArray(model) || !Array.isArray(model.measures)) {
    throw new TypeError('measures is the JSON of a file of measures: { version, table, dimensions, measures, params }');
  }
}

const dimensionsOf = (model) => (Array.isArray(model.dimensions) ? model.dimensions : []);
const paramsOf = (model) => (model.params && typeof model.params === 'object' ? model.params : {});

// { metrics, dimensions, attributes, synonyms }: what validateDashboard takes as `dictionary`.
// An attribute is a dimension with `attribute_of`. `synonyms` gives the name of each synonym.
export function measuresDictionary(model) {
  checkShape(model);
  const synonyms = {};
  for (const item of [...model.measures, ...dimensionsOf(model)]) {
    for (const word of Array.isArray(item.synonyms) ? item.synonyms : []) {
      if (typeof word === 'string' && !Object.hasOwn(synonyms, word)) {
        synonyms[word] = item.name;
      }
    }
  }
  return {
    metrics: model.measures.map((item) => item.name),
    dimensions: dimensionsOf(model).filter((item) => !item.attribute_of).map((item) => item.name),
    attributes: dimensionsOf(model).filter((item) => item.attribute_of).map((item) => item.name),
    synonyms,
  };
}

function sentence(text) {
  const trimmed = text.trim();
  return !trimmed || '.!?'.includes(trimmed[trimmed.length - 1]) ? trimmed : `${trimmed}.`;
}

function typeText(type) {
  if (type === 'boolean') {
    return 'true or false';
  }
  if (type === 'string') {
    return 'a text';
  }
  if (type === 'number') {
    return 'a number';
  }
  return `one of ${(Array.isArray(type) ? type : []).map(String).join(', ')}`;
}

// "- revenue: Revenue, eur. Revenue of the orders. Also: sales, turnover."
function line(name, head, item) {
  const parts = head.filter(Boolean).join(', ');
  let text = `- ${name}${parts ? `: ${parts}` : ''}.`;
  if (typeof item.description === 'string' && item.description.trim()) {
    text += ` ${sentence(item.description)}`;
  }
  if (Array.isArray(item.synonyms) && item.synonyms.length) {
    text += ` Also: ${item.synonyms.join(', ')}.`;
  }
  return text;
}

// The text a model reads: one line per measure, dimension, attribute and param, the time column.
// The same as `Model.prompt_text()` in Python.
export function measuresText(model) {
  checkShape(model);
  const sections = [];
  const section = (title, lines) => {
    if (lines.length) {
      sections.push(`${title}:\n${lines.join('\n')}`);
    }
  };
  const dimensions = dimensionsOf(model);
  section('Measures', model.measures.map((item) => line(item.name, [item.label, item.format], item)));
  section('Dimensions', dimensions.filter((item) => !item.attribute_of).map((item) => line(item.name, [item.label], item)));
  section('Attributes, shown next to their dimension', dimensions.filter((item) => item.attribute_of).map((item) => line(item.name, [item.label, `describes ${item.attribute_of}`], item)));
  if (model.time_column) {
    sections.push(`Time column: ${model.time_column}.`);
  }
  section('Params', Object.entries(paramsOf(model)).map(([name, item]) => line(name, [item.label, typeText(item.type)], item)));
  return sections.join('\n\n');
}
