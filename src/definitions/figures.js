// What the declarations of the key figures share (<score-card>, <bi-value>). Pure module.
import { comparisonMethod } from '../query_spec.js';
import { previousRange } from '../periods.js';

// The other query of a key figure in the outputs (outputs.queries of src/registry.js): with table and compare, the same
// query on the period compared. (With named measures the engine computes the comparison in the main query.)
export function previousQuery(spec, attrs, state = {}) {
  if (spec.mode !== 'table' || !Object.hasOwn(attrs, 'compare') || attrs.compare === null) {
    return {};
  }
  let method = null;
  try {
    method = comparisonMethod(attrs.compare, state.options?.period_comparison_method);
  }
  catch {
    method = null;
  }
  const range = method && spec.date_range ? previousRange(spec.date_range, method) : null;
  return range ? { previous: { ...spec, date_range: range } } : {};
}
