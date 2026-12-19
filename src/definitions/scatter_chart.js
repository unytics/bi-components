// <scatter-chart by="store" measure="revenue, margin_rate" size="orders" color="region">: one point per value of by,
// placed by two measures, X then Y; size, a third measure, its area; color, a column that describes by, its colour.
//
// The declaration of a definition (src/registry.js) at the level of ECharts: its drawing is
// src/components/scatter_chart.js. Pure module.
import { SHAPE_CHART, measures } from '../attributes.js';
import { splitList } from '../query_spec.js';
import { SCATTER_LIMIT, refuse } from '../components/chart_shapes.js';

const cannot = { refused: 'cannot be drawn in {channel}: take it out of include, or use a data-table' };

export default {
  tag: 'scatter-chart',
  level: 'option',
  describe: { name: { en: 'Scatter chart', fr: 'Nuage de points' } },
  manifest: {
    kind: 'chart',
    summary: 'One point per value of by, placed by two measures, X then Y. 2000 points at most, unless limit says otherwise.',
    example: '<scatter-chart measure="revenue, margin_rate" by="store" size="orders" color="region"></scatter-chart>',
    requires: [['by'], ['measure']],
    attributes: {
      ...SHAPE_CHART,
      measure: measures,
      size: { type: 'measure', description: 'A third measure: the area of each point.' },
      color: { type: 'dimension', description: 'A column that describes by (the region of a store): one color per value, with a legend.' },
    },
  },
  query: {
    multi: true,
    // The points kept under limit are the biggest on X
    sort: (attrs) => ({ sort_by: splitList(attrs.measure)[0] || null, sort_ascending: false }),
    check({ measure }) {
      const count = splitList(measure).length;
      if (count && count !== 2) {
        throw refuse('several-measures', '<scatter-chart> takes two measures, X then Y: measure="revenue, margin_rate". A third one goes in size="...", the area of the points.');
      }
    },
    // X, Y, then the size; the color describes by, as the attributes of a <data-table>
    spec(spec, attrs) {
      const size = (attrs.size || '').trim();
      const color = (attrs.color || '').trim();
      const attributes = [...(spec.attributes || []), ...(color ? [color] : [])];
      return {
        ...spec,
        measures: [...spec.measures, ...(size ? [size] : [])],
        attributes: spec.mode === 'semantic' && !attributes.length ? null : attributes,
        limit: spec.limit ?? SCATTER_LIMIT,
      };
    },
  },

  outputs: {
    verdicts: { email: 'pass', xlsx: 'pass', png: 'pass', teams: cannot, slack: cannot, google_chat: cannot },
    shape: 'points',
  },
};
