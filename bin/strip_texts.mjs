// The texts of the declarations, left out of a page bundle (dist/bi-components.js, a bundle of `bi-components bundle`).
// What a model and the validator read of a component (its summary, its example, the description of each attribute, the
// names models write by mistake) and what the outputs do with it (its verdicts) are for the manifest, the reference,
// the validator, the Host and the outputs, which keep them: a page draws without them. Left out, they are about a
// fifth of the page bundle.
//
// stripTexts(source) changes the text of a module of declarations (the modules of the components,
// src/components/<tag>/index.js, through bin/define_keys.mjs; the pieces of the charts of series
// src/components/series_charts.js and src/attributes.js here) before the bundler reads it: the value of each property named below becomes '' (a text) or undefined (the rest). A property is
// a name followed by ':' right after '{' or ','; strings, templates, comments and regular expressions are skipped
// whole, so that nothing inside them is taken for one. The constants only these values used are then left out of the
// bundle by the bundler, as any code no one uses.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { after as afterChar, isComment, skipExpression, skipLiteral } from './js_text.mjs';

const TEXTS = new Set(['summary', 'example', 'semanticExample', 'sandboxSummary', 'description']);
const DROPPED = new Set(['outputs', 'verdicts', 'mistakes']);
// The modules whose texts go here: the attributes the components of the library share, in the package at `root` (the
// modules of the components themselves: definitionKeysPlugin of bin/define_keys.mjs, which strips their texts too)
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const strippedModules = (root) => new RegExp(`^${escape(path.resolve(root))}[\\\\/]src[\\\\/](components[\\\\/]series_charts|attributes)\\.js$`);

const IDENTIFIER = /[A-Za-z_$][\w$]*/y;

// The outputs (dist/bi-components-outputs.js) keep what they do with each component, and leave out the texts, the
// rules of check, which only the page and the validators run, and the mistakes, which only the validators read
// (stripTextsPlugin(root, { keepOutputs: true }))
export function stripTexts(source, { keepOutputs = false } = {}) {
  const dropped = keepOutputs ? new Set(['check', 'mistakes']) : DROPPED;
  let out = '';
  let previous = '';
  let i = 0;
  while (i < source.length) {
    const char = source[i];
    const end = skipLiteral(source, i, previous);
    if (end !== -1) {
      out += source.slice(i, end);
      // A comment changes nothing of what comes before it
      if (!isComment(source, i)) {
        previous = 'x';
      }
      i = end;
      continue;
    }
    IDENTIFIER.lastIndex = i;
    const word = /[A-Za-z_$]/.test(char) && (i === 0 || !/[\w$]/.test(source[i - 1])) ? IDENTIFIER.exec(source)?.[0] : null;
    if (word) {
      const after = i + word.length;
      const colon = source.slice(after).match(/^\s*:(?!:)/);
      if ((previous === '{' || previous === ',') && colon && (TEXTS.has(word) || dropped.has(word))) {
        const valueStart = after + colon[0].length;
        const valueEnd = skipExpression(source, valueStart, ',}])');
        out += `${word}: ${TEXTS.has(word) ? "''" : 'void 0'}`;
        // What follows the value (its newline, a comment) is kept
        const trailing = source.slice(valueStart, valueEnd).match(/\s*$/)[0];
        out += trailing;
        i = valueEnd;
        previous = 'x';
        continue;
      }
      out += word;
      i = after;
      previous = 'x';
      continue;
    }
    out += char;
    if (!/\s/.test(char)) {
      previous = afterChar(char);
    }
    i += 1;
  }
  return out;
}

// The esbuild plugin of a page bundle: the declarations of the package at `root` without their texts
export const stripTextsPlugin = (root, options = {}) => ({
  name: 'bi-components-strip-texts',
  setup(build) {
    build.onLoad({ filter: strippedModules(root) }, async (args) => ({
      contents: stripTexts(await readFile(args.path, 'utf8'), options),
      loader: 'js',
      resolveDir: path.dirname(args.path),
    }));
  },
});
