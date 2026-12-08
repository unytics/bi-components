// A Markdoc page with the tags of BI Components: parsed, checked and rendered by Markdoc, then drawn by the
// components. The queries are answered in the browser by DuckDB-WASM, on the orders and the file of measures of
// the examples (the {% source-table %} of the page). No server, no key.
//
// What an application does, in order:
// 1. the Markdoc config of the tags (markdocConfig), next to the tags of its own if it has any;
// 2. the text checked (validateMarkdoc): Markdoc's checks (an unknown attribute, a wrong type, a value that is
//    not one of the choices), then the validator of the library (a measure that is not in the file of measures),
//    each problem with its line in the text;
// 3. the text rendered to HTML (Markdoc.renderers.html), which the components draw.
//
// ?doc=wrong-attribute shows a page the check refuses.
import Markdoc from '@markdoc/markdoc';
import { markdocConfig, validateMarkdoc } from '../../../packages/markdoc/index.js';
import '../../../dist/bi-components.js';

const here = (file) => new URL(file, import.meta.url).href;
const show = (id, text) => { document.getElementById(id).textContent = text; };

const example = { problems: null };
window.example = example;

async function main() {
  const measures = await (await fetch(here('../data/measures.json'))).json();
  const which = new URLSearchParams(location.search).get('doc') || '';
  const source = await (await fetch(here(`dashboard${which ? `-${which}` : ''}.mdoc`))).text();
  show('source', source);

  // 1. The config: the tags of BI Components (spread your own next to them)
  const config = markdocConfig();

  // 2. The check, with the measures of the application
  const result = validateMarkdoc(source, { measures, setup: 'page', config });
  example.problems = result.errors;
  if (!result.ok) {
    show('problems', `The page has problems:\n${result.errors.map((error) => `- line ${error.line}: ${error.message}`).join('\n')}`);
    document.getElementById('problems').hidden = false;
    return;
  }

  // 3. The HTML of the page: the tags are the elements of BI Components
  const html = Markdoc.renderers.html(Markdoc.transform(Markdoc.parse(source), config));
  show('html', html);
  document.getElementById('page').innerHTML = html;
}

main().catch((error) => show('problems', String(error?.stack || error)));
