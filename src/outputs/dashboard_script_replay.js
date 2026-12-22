// The queries of a dashboard script answered from an answers file, on a server and in the tabs of the outputs: the script is run
// from the start with the answers known, and stops at the first ones that are not. Pure module.
import { checkAnswer } from '../answer.js';
import { CONTRACT } from '../capabilities.js';
import { wholeQuery } from '../dashboard_read.js';
import { waves } from '../dashboard_script.js';
import { queryKey } from './key.js';

// Returns { respond(specs), asked() }. respond gives the results of a wave, in order ({ answer } or { error }), or
// { missing: [{ key, spec }] }
export function replay({ answers, errors, state }) {
  const count = waves();
  const asked = new Map();
  const once = (queries) => Array.from(new Map(queries.map((query) => [query.key, query])).values());
  return {
    asked: () => Array.from(asked.values()),
    respond(specs) {
      const wave = specs.map((one) => {
        const spec = wholeQuery(one, state);
        return { key: queryKey(spec), spec };
      });
      count(wave.map(({ key }) => key));
      wave.forEach((query) => asked.set(query.key, query));
      const missing = once(wave.filter(({ key }) => !answers[key] && !errors[key]));
      if (missing.length) {
        return { missing };
      }
      return { results: wave.map(({ key, spec }) => {
        if (errors[key]) {
          return { error: String(errors[key].message || 'refused') };
        }
        const { columns, rows, meta } = checkAnswer(spec, answers[key]);
        return { answer: { contract: CONTRACT, columns, rows, meta: meta ?? {} } };
      }) };
    },
  };
}
