// The components of a document the registry does not have, for the outputs made on a server (scopeDocument of
// src/outputs/kinds.js): those its scripts define (BIComponents.define in a <script>, read without running it:
// src/inline_definitions.js), and those of a bundle of your own (its manifest, src/bundle.js). Not in a page, whose
// registry holds them (bi-components-outputs.js).
import { definitionOf } from '../registry.js';
import { inlineDefinitions } from '../inline_definitions.js';

// A component a document defines in its own <script>: the outputs draw a table of its data, as they do for a
// definition without an image of its own; never an image
const INLINE = 'is defined in a script of the page';
const INLINE_VERDICTS = {
  '*': { simplified: `${INLINE}: {channel} shows a table of its data` },
  xlsx: 'pass',
  png: { refused: `${INLINE}: <output-png> draws the charts of the library and of the components it loads` },
};

const inlineDefinition = (tag, kind, multi) => ({
  tag, level: 'element', builtin: false, inline: true,
  manifest: { kind: kind === 'chart' ? 'chart' : 'table', attributes: {}, requires: [] },
  query: { multi: multi ?? true },
  outputs: { verdicts: INLINE_VERDICTS },
});

// A component of a bundle of your own whose module is not loaded here: what its manifest says of it in the outputs
const bundleDefinition = (tag, entry, component) => ({
  tag, level: component.level, builtin: false,
  manifest: { kind: entry.kind, attributes: {}, requires: [] },
  query: { multi: true },
  outputs: { verdicts: component.verdicts, shape: component.shape, block: component.block ?? undefined, problems: component.problems },
});

const isCode = (node) => node.tag === 'script' && node.attrs.src === undefined && /^(|module|(text|application)\/(java|ecma)script)$/i.test((node.attrs.type || '').trim());

// The `defined` of scopeDocument: nodes -> Map(tag -> definition)
// - bundle: { absent, tags, components }, readBundle of src/bundle.js or `bundle` of bundleManifest (src/manifest.js)
// - readDefinitions: what reads the definitions of the scripts (inlineDefinitions, or those the validator read)
export const definedBy = (bundle, readDefinitions = inlineDefinitions) => (nodes) => {
  const absent = new Set(bundle?.absent || []);
  const defined = new Map(Object.entries(bundle?.tags || {}).filter(([tag]) => !definitionOf(tag) && bundle.components?.[tag])
    .map(([tag, entry]) => [tag, bundleDefinition(tag, entry, bundle.components[tag])]));
  const scripts = nodes.filter(isCode).map((node) => ({ text: node.children.map((child) => child.text ?? '').join(''), offset: node.offset }));
  for (const found of scripts.length ? readDefinitions(scripts).definitions : []) {
    if (!found.problems.length && !definitionOf(found.tag) && !absent.has(found.tag) && !defined.has(found.tag)) {
      defined.set(found.tag, inlineDefinition(found.tag, found.manifest.kind, found.multi));
    }
  }
  return defined;
};
