// The manifest of a bundle of your own (`bi-components bundle` writes it next to the bundle, bin/bundle.mjs), or of
// components of your own (`bi-components manifest --components`): { contract, library_version, builtins, tags,
// components }. `builtins`: the components of the library the bundle holds, every one when it is not written; `tags`
// and `components`: those of your own, as the manifest of dist/ writes those of the library. It is saved and read by
// other versions of the library: it carries `contract`, and one of another contract, or of none, is refused.
// Pure module: the validator (src/manifest.js: bundleManifest), the outputs (src/outputs/kinds.js) and the Host read it.
import { definitions } from './registry.js';
import { CONTRACT, showContract } from './capabilities.js';

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const SHAPE = 'the manifest of a bundle (bi-components bundle writes it next to the bundle) or of components (bi-components manifest --components): { contract, library_version, builtins, tags, components }';

// The manifest checked -> { builtins, absent, tags, components }: `absent`, the components of the library it does
// not hold. Throws a TypeError that says what to write again.
export function readBundle(bundle) {
  if (!isObject(bundle)) {
    throw new TypeError(`bundle is ${SHAPE}`);
  }
  if (bundle.contract !== CONTRACT) {
    throw new TypeError(`bundle: the file has ${bundle.contract === undefined || bundle.contract === null ? 'no contract' : `contract ${showContract(bundle.contract)}`}, this version of BI Components reads contract ${CONTRACT}. Build it again with this version: bi-components bundle (or bi-components manifest --components)`);
  }
  const library = definitions().filter((definition) => definition.builtin).map((definition) => definition.tag);
  const builtins = bundle.builtins ?? library;
  if (!Array.isArray(builtins) || builtins.some((tag) => !library.includes(tag))) {
    throw new TypeError(`bundle: builtins is the list of the components of the library the bundle holds, among ${library.join(', ')}`);
  }
  if (!isObject(bundle.tags) || !isObject(bundle.components) || Object.keys(bundle.tags).some((tag) => !isObject(bundle.tags[tag]) || !isObject(bundle.components[tag]))) {
    throw new TypeError(`bundle is ${SHAPE}: each tag of "tags" with its entry in "components"`);
  }
  const old = Object.keys(bundle.components).find((tag) => bundle.components[tag].level !== undefined);
  if (old) {
    throw new TypeError(`bundle: <${old}> has level, written by an earlier version (type now): build it again with this version, bi-components bundle (or bi-components manifest --components)`);
  }
  return { builtins: [...builtins], absent: library.filter((tag) => !builtins.includes(tag)), tags: bundle.tags, components: bundle.components };
}
