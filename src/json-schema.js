// A small JSON Schema (2020-12) checker: the keywords the schemas of the contract use (schema/*.schema.json),
// and no more. The conformance suite (src/conformance.js) runs in Node and in a page, with no dependency, so it
// cannot load Ajv. tests/json_schema.test.mjs checks that it agrees with Ajv on both schemas.
//
//   import { schemaErrors } from 'bi-components/src/json-schema.js';
//   schemaErrors(answerSchema, { rows: 'x' }, '#/$defs/result');  // ['/rows: is not array']
//
// Known keywords: $ref (local, "#/$defs/..."), type, enum, const, oneOf, anyOf, allOf, not, required, properties,
// additionalProperties, propertyNames, minProperties, maxProperties, items, prefixItems, minItems, maxItems,
// uniqueItems, minLength, maxLength, pattern, minimum, maximum, exclusiveMinimum, exclusiveMaximum. Annotations
// ($id, title, description, examples...) are ignored. An unknown keyword that would check something throws:
// a schema of the contract that uses a new one must be supported here first, never skipped.

const ANNOTATIONS = new Set(['$schema', '$id', '$defs', '$comment', 'title', 'description', 'examples', 'default', 'deprecated', 'readOnly', 'writeOnly']);
const KEYWORDS = new Set([
  '$ref', 'type', 'enum', 'const', 'oneOf', 'anyOf', 'allOf', 'not', 'required', 'properties', 'additionalProperties',
  'propertyNames', 'minProperties', 'maxProperties', 'items', 'prefixItems', 'minItems', 'maxItems', 'uniqueItems',
  'minLength', 'maxLength', 'pattern', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum',
]);

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

function typeOf(value) {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  if (typeof value === 'number') {
    return Number.isInteger(value) ? 'integer' : 'number';
  }
  return typeof value;
}

const hasType = (value, type) => typeOf(value) === type || (type === 'number' && typeOf(value) === 'integer');

// The equality of JSON Schema: the same JSON value, keys in any order
function equal(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => equal(item, b[index]));
  }
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && equal(a[key], b[key]));
  }
  return a === b;
}

// The length of a text as JSON Schema counts it: in characters, not UTF-16 units
const length = (text) => Array.from(text).length;

function resolve(root, ref) {
  if (!ref.startsWith('#')) {
    throw new Error(`json-schema.js reads local references only ("#/$defs/..."), not ${ref}`);
  }
  return ref.slice(1).split('/').filter(Boolean)
    .map((part) => decodeURIComponent(part).replace(/~1/g, '/').replace(/~0/g, '~'))
    .reduce((node, part) => {
      if (!node || !Object.hasOwn(node, part)) {
        throw new Error(`json-schema.js: ${ref} names nothing in the schema`);
      }
      return node[part];
    }, root);
}

const patterns = new Map();
function pattern(source) {
  if (!patterns.has(source)) {
    patterns.set(source, new RegExp(source, 'u'));
  }
  return patterns.get(source);
}

function check(root, schema, value, path, errors) {
  if (schema === true) {
    return;
  }
  if (schema === false) {
    errors.push(`${path || '/'}: no value is allowed here`);
    return;
  }
  for (const key of Object.keys(schema)) {
    if (!KEYWORDS.has(key) && !ANNOTATIONS.has(key)) {
      throw new Error(`json-schema.js does not know the keyword "${key}": support it before using it in a schema`);
    }
  }
  const fail = (message) => errors.push(`${path || '/'}: ${message}`);
  const sub = (child, item, childPath) => {
    const found = [];
    check(root, child, item, childPath, found);
    return found;
  };

  if (schema.$ref !== undefined) {
    check(root, resolve(root, schema.$ref), value, path, errors);
  }
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((type) => hasType(value, type))) {
      fail(`is not ${types.join(' or ')}`);
      return;  // the other keywords would only repeat it
    }
  }
  if (schema.enum !== undefined && !schema.enum.some((item) => equal(item, value))) {
    fail(`is not one of ${JSON.stringify(schema.enum)}`);
  }
  if (Object.hasOwn(schema, 'const') && !equal(schema.const, value)) {
    fail(`is not ${JSON.stringify(schema.const)}`);
  }
  if (schema.allOf) {
    schema.allOf.forEach((child) => check(root, child, value, path, errors));
  }
  if (schema.anyOf && !schema.anyOf.some((child) => !sub(child, value, path).length)) {
    fail('matches none of anyOf');
  }
  if (schema.oneOf) {
    const results = schema.oneOf.map((child) => sub(child, value, path));
    const passing = results.filter((found) => !found.length).length;
    if (passing !== 1) {
      // With none, the errors of the closest branch: the one with the fewest
      const closest = passing ? [] : results.reduce((best, found) => (found.length < best.length ? found : best));
      fail(passing ? `matches ${passing} schemas of oneOf, not one` : `matches none of oneOf (${closest.join('; ')})`);
    }
  }
  if (schema.not && !sub(schema.not, value, path).length) {
    fail('matches a schema it must not match');
  }

  if (typeof value === 'string') {
    if (schema.minLength !== undefined && length(value) < schema.minLength) {
      fail(`is shorter than ${schema.minLength} characters`);
    }
    if (schema.maxLength !== undefined && length(value) > schema.maxLength) {
      fail(`is longer than ${schema.maxLength} characters`);
    }
    if (schema.pattern !== undefined && !pattern(schema.pattern).test(value)) {
      fail(`does not match ${schema.pattern}`);
    }
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) {
      fail(`is below ${schema.minimum}`);
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      fail(`is above ${schema.maximum}`);
    }
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) {
      fail(`is not above ${schema.exclusiveMinimum}`);
    }
    if (schema.exclusiveMaximum !== undefined && value >= schema.exclusiveMaximum) {
      fail(`is not below ${schema.exclusiveMaximum}`);
    }
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      fail(`has fewer than ${schema.minItems} items`);
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      fail(`has more than ${schema.maxItems} items`);
    }
    if (schema.uniqueItems && value.some((item, index) => value.findIndex((other) => equal(other, item)) !== index)) {
      fail('has the same item twice');
    }
    const prefix = schema.prefixItems || [];
    prefix.forEach((child, index) => index < value.length && check(root, child, value[index], `${path}/${index}`, errors));
    if (schema.items !== undefined) {
      value.slice(prefix.length).forEach((item, index) => check(root, schema.items, item, `${path}/${index + prefix.length}`, errors));
    }
  }
  if (isObject(value)) {
    const keys = Object.keys(value);
    for (const key of schema.required || []) {
      if (!Object.hasOwn(value, key)) {
        fail(`has no ${key}`);
      }
    }
    if (schema.minProperties !== undefined && keys.length < schema.minProperties) {
      fail(`has fewer than ${schema.minProperties} keys`);
    }
    if (schema.maxProperties !== undefined && keys.length > schema.maxProperties) {
      fail(`has more than ${schema.maxProperties} keys`);
    }
    const properties = schema.properties || {};
    for (const key of keys) {
      const childPath = `${path}/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`;
      if (schema.propertyNames !== undefined && sub(schema.propertyNames, key, childPath).length) {
        fail(`has a key that is not allowed: ${JSON.stringify(key)}`);
      }
      if (Object.hasOwn(properties, key)) {
        check(root, properties[key], value[key], childPath, errors);
      }
      else if (schema.additionalProperties !== undefined) {
        if (schema.additionalProperties === false) {
          fail(`has a key it may not have: ${JSON.stringify(key)}`);
        }
        else {
          check(root, schema.additionalProperties, value[key], childPath, errors);
        }
      }
    }
  }
}

// The problems of a value against a schema, as texts ("/rows/0/revenue: is not number or ..."): none when valid.
// `ref` checks against a definition of the schema: '#/$defs/batch'.
export function schemaErrors(schema, value, ref = '#') {
  const errors = [];
  check(schema, resolve(schema, ref), value, '', errors);
  return Array.from(new Set(errors));
}
