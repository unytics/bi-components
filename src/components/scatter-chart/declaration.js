// <scatter-chart by="store" measure="revenue, margin_rate" size="orders" color="region">: one point per value of by,
// placed by two measures, X then Y; size, a third measure, its area; color, a column that describes by, its colour.
//
// The declaration of a definition (src/registry.js) of type echarts: its drawing is
// index.js. Pure module.
import { splitList } from '../../query_spec.js';
import { SCATTER_LIMIT } from '../chart_shapes.js';

const cannot = { refused: 'cannot be drawn in {channel}: take it out of include, or use a data-table' };

export default {
  tag: 'scatter-chart',
  type: 'echarts',
  summary: 'One point per value of by, placed by two measures, X then Y. 2000 points at most, unless limit says otherwise.',
  example: '<scatter-chart measure="revenue, margin_rate" by="store" size="orders" color="region"></scatter-chart>',
  attributes: {
    table: {},
    measures: { required: true },
    by: { required: true },
    size: { type: 'measure', description: 'A third measure: the area of each point.' },
    color: { type: 'dimension', description: 'A column that describes by (the region of a store): one color per value, with a legend.' },
  },
  describe: { name: { en: 'Scatter chart', fr: 'Nuage de points' } },
  check: [
    { if: { measure: ['count>0', 'count!=2'] }, code: 'several-measures', message: '<scatter-chart> takes two measures, X then Y: measure="revenue, margin_rate". A third one goes in size="...", the area of the points.' },
  ],
  query: {
    // The points kept under limit are the biggest on X
    sort: (attrs) => ({ sort_by: splitList(attrs.measure)[0] || null, sort_ascending: false }),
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
