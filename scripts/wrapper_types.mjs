// The attributes of every tag as TypeScript interfaces, for the React and Vue wrappers (packages/): written
// from src/manifest.js by `npm run build` into packages/attributes.d.ts. tests/wrappers.test.mjs fails when the
// file is not the one the manifest gives.
import { MANIFEST } from '../src/manifest.js';

const camel = (name) => name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
const pascal = (tag) => tag.replace(/(^|-)([a-z])/g, (_, dash, letter) => letter.toUpperCase());
const quote = (value) => `'${String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

// An attribute -> its TypeScript type. The values of an enum are suggested, not imposed: an engine may accept
// its own (a comparison of its calendar), and the validator says what is wrong.
function typeOf(attribute) {
  // Written alone, as compare, stacked or download: its description says "without a value" or "alone"
  const bare = /without a value|\balone\b/i.test(attribute.description) ? ['true'] : [];
  switch (attribute.type) {
    case 'boolean':
      return 'boolean';
    case 'integer':
      return 'number | string';
    case 'json':
      return 'string | Record<string, unknown> | unknown[]';
    case 'enum':
      return [...(attribute.list ? [] : (attribute.values || []).map(quote)), ...bare, '(string & {})'].join(' | ');
    default:
      return ['string', ...bare].join(' | ');
  }
}

const comment = (text) => `  /** ${String(text).replace(/\*\//g, '* /').replace(/\s+/g, ' ').trim()} */`;

export function wrapperTypes(manifest = MANIFEST) {
  const lines = [
    '// The attributes of every tag of BI Components, for the React and Vue wrappers.',
    '// Written by `npm run build` from src/manifest.js (scripts/wrapper_types.mjs): do not edit.',
    '//',
    '// A prop is an attribute in camelCase: breakdownBy for breakdown-by. true writes an attribute with no value',
    '// (horizontal), false or undefined none; an object is written as JSON.',
    '',
  ];
  const names = [];
  for (const [tag, definition] of Object.entries(manifest.tags)) {
    const name = `${pascal(tag)}Attributes`;
    names.push([tag, name]);
    lines.push(`/** <${tag}>: ${String(definition.summary || '').replace(/\*\//g, '* /').replace(/\s+/g, ' ').trim()} */`);
    lines.push(`export interface ${name} {`);
    for (const [attribute, spec] of Object.entries(definition.attributes)) {
      if (spec.internal) {
        continue;
      }
      lines.push(comment(spec.description));
      lines.push(`  ${/^[a-z][a-zA-Z]*$/.test(camel(attribute)) ? camel(attribute) : quote(camel(attribute))}?: ${typeOf(spec)};`);
    }
    lines.push('}', '');
  }
  lines.push('/** Every tag, with the interface of its attributes */');
  lines.push('export interface TagAttributes {');
  for (const [tag, name] of names) {
    lines.push(`  ${quote(tag)}: ${name};`);
  }
  lines.push('}', '');
  return lines.join('\n');
}
