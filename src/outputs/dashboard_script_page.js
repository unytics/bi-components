// The dashboard script in the tabs of the outputs of a page: (code, input) -> { asked, html } or { asked, missing }, the same as
// runDashboardScript of dashboard_script_node.js, in the frame of the page.
import { dashboardReaders } from '../dashboard_read.js';
import { drive } from '../dashboard_script_dom.js';
import { unmark } from '../dashboard_script_run.js';
import { formatValue } from '../format.js';
import { replay } from './dashboard_script_replay.js';

export async function runInPage(code, { html, day, lang, state, answers, errors }, { nonce = '' } = {}) {
  const document = new DOMParser().parseFromString(html, 'text/html');
  const mark = unmark(document);
  const dashboard = dashboardReaders({ state: () => state, formatText: (value, format) => formatValue(value, format, { locale: lang }) });
  const { asked, respond } = replay({ answers, errors, state });
  let missing = null;
  const done = await drive(code, {
    nonce, document, dashboard, day,
    respond(specs) {
      const wave = respond(specs);
      missing = wave.missing;
      return wave.results ?? null;
    },
  });
  if (!done) {
    return { asked: asked(), missing };
  }
  mark();
  return { asked: asked(), html: `<!DOCTYPE html>${document.documentElement.outerHTML}` };
}
