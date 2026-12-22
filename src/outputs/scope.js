// The components of a document the registry does not have, for the outputs made on a server (scopeDocument of
// src/outputs/kinds.js): those it defines (a <script type="application/json" data-bi-definition> each, read from its
// JSON: src/definition_blocks.js), and those of a bundle of your own (its manifest, src/bundle.js). Not in a page,
// whose registry holds them (bi-components-outputs.js).
import { definitionOf } from '../registry.js';
import { readBlock } from '../definition_blocks.js';
import { LIBRARY, VALUE_LIBRARY } from '../attributes.js';

// A component a document defines in its own <script>: the outputs draw a table of its data, as they do for a
// definition without an image of its own; never an image
const INLINE = 'is defined in a script of the page';
const INLINE_VERDICTS = {
  '*': { simplified: `${INLINE}: {channel} shows a table of its data` },
  xlsx: 'pass',
  png: { refused: `${INLINE}: <output-png> draws the charts of the library and of the components it loads` },
};

const inlineDefinition = ({ tag, manifest, query }) => ({
  tag, type: 'element', builtin: false, inline: true,
  manifest: { kind: manifest.kind === 'chart' ? 'chart' : 'table', attributes: {}, requires: [] },
  query: { multi: query.multi ?? true, check: query.check },
  outputs: { verdicts: INLINE_VERDICTS },
});

// A component of a bundle of your own whose module is not loaded here: what its manifest says of it in the outputs
const bundleDefinition = (tag, entry, component) => ({
  tag, type: component.type, builtin: false,
  manifest: { kind: entry.kind, attributes: {}, requires: [] },
  query: { multi: true, check: component.check, none: component.asks === false },
  outputs: { verdicts: component.verdicts, shape: component.shape, block: component.block ?? undefined, problems: component.problems },
});

const isBlock = (node) => node.tag === 'script' && (node.attrs.type || '').trim().toLowerCase() === 'application/json' && node.attrs['data-bi-definition'] !== undefined;

// The definitions of the blocks of a document, those without a problem
const blocksOf = (nodes) => nodes.filter(isBlock).map((node) => readBlock(node.children.map((child) => child.text ?? '').join(''), { attributes: { LIBRARY, VALUE_LIBRARY } }).definition).filter(Boolean);

// The `defined` of scopeDocument: nodes -> Map(tag -> definition)
// - bundle: { absent, tags, components }, readBundle of src/bundle.js or `bundle` of bundleManifest (src/manifest.js)
// - readDefinitions: what reads the definitions of the blocks (blocksOf, or those the validator read)
export const definedBy = (bundle, readDefinitions = blocksOf) => (nodes) => {
  const absent = new Set(bundle?.absent || []);
  const defined = new Map(Object.entries(bundle?.tags || {}).filter(([tag]) => !definitionOf(tag) && bundle.components?.[tag])
    .map(([tag, entry]) => [tag, bundleDefinition(tag, entry, bundle.components[tag])]));
  for (const found of readDefinitions(nodes)) {
    if (!definitionOf(found.tag) && !absent.has(found.tag) && !defined.has(found.tag)) {
      defined.set(found.tag, inlineDefinition(found));
    }
  }
  return defined;
};
