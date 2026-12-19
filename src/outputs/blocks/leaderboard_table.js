// <leaderboard-table> in the static outputs: the block of its shape (src/outputs/content.js), from its answer. Its declaration is
// src/definitions/leaderboard_table.js; the outputs only load this part. Pure module.
import declaration from '../../definitions/leaderboard_table.js';
import { drawOutputs } from '../../registry.js';
import { change, LEADERBOARD_ROWS, previousOf } from '../../components/explorer_model.js';

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

function block(answer, ctx) {
  const { spec, by } = ctx;
  const measure = spec.measures[0];
  const size = parseInt(ctx.attr('limit'), 10) || LEADERBOARD_ROWS;
  const rows = (answer.rows || []).slice(0, size);
  const total = rows.reduce((sum, row) => sum + (isNumber(row[measure]) ? row[measure] : 0), 0);
  return {
    categories: rows.map((row) => ctx.labelText(row[by])),
    series: [{ name: ctx.label(measure), kind: 'main', values: rows.map((row) => (isNumber(row[measure]) ? row[measure] : null)), format: ctx.formatOf(measure) }],
    shares: rows.map((row) => (isNumber(row[measure]) && total ? row[measure] / total : null)),
    previous: rows.map((row) => previousOf(row, answer, measure)),
    changes: rows.map((row) => change(row[measure], previousOf(row, answer, measure)).ratio),
  };
}

drawOutputs(declaration, { tag: 'leaderboard-table', block });
