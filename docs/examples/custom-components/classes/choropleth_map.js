// PROTOTYPE, the class form of ../components/choropleth_map.js (docs/proto/classes-vs-objects.md).
// <my-choropleth-map measure="revenue" by="country">: the countries of Europe coloured by a measure, a map of ECharts
// (series map) on the shapes of vendor/europe.js. A click on a country filters the page; the email and the PNG draw the
// same option.
import EUROPE from '../vendor/europe.js';
import { isNumber, namesOf, projectionOf, shapeOf } from '../components/geo.js';

export default ({ EChartsElement }) => class MyChoroplethMap extends EChartsElement {
  static tag = 'my-choropleth-map';
  static summary = 'A map of Europe: each country coloured by a measure, from a dimension that names countries (France, Germany...). A click on a country filters the page.';
  static attributes = {
    measure: { required: true },
    by: { required: true, description: 'The dimension that names the countries, in English (France, Czechia, United Kingdom).' },
    names: { description: 'Values of by that are not English names of countries: names="Deutschland:Germany, Belgique:Belgium".' },
  };
  static check = [{ if: { by: 'matches ,' }, code: 'invalid-value', message: '<my-choropleth-map> colours one dimension: by="country".' }];
  static maps = { europe: EUROPE };

  static render({ rows, measure, by, attrs }, { format, colors, mix, selected, selection }) {
    const names = namesOf(attrs.names);
    const placed = rows.filter((row) => isNumber(row[measure]) && shapeOf(row[by], names));
    const values = placed.map((row) => row[measure]);
    const [min, max] = [Math.min(...values), Math.max(...values)];
    return {
      tooltip: { formatter: ({ name, value }) => (isNumber(value) ? `${name}: ${format(value)}` : name) },
      visualMap: {
        min, max, calculable: false, orient: 'horizontal', left: 0, bottom: 0, itemHeight: 140,
        text: [format(max, { compact: true }), format(min, { compact: true })],
        inRange: { color: [mix(0.15, '#ffffff', colors.primary), colors.primary] },
      },
      series: [{
        type: 'map', map: 'europe', selectedMode: false, ...projectionOf(placed.map((row) => shapeOf(row[by], names))),
        // The shapes named by the values of by: a click on one filters on its value
        nameMap: Object.fromEntries(placed.map((row) => [shapeOf(row[by], names).properties.name, String(row[by])])),
        data: placed.map((row) => ({ name: String(row[by]), value: row[measure], itemStyle: selection.length && !selected(row[by]) ? { opacity: 0.3 } : {} })),
        labelLayout: { hideOverlap: true },
        label: { show: true, fontWeight: 600, formatter: ({ value }) => (isNumber(value) ? format(value, { compact: true }) : '') },
        itemStyle: { areaColor: mix(0.07, colors.background, colors.text), borderColor: colors.background },
        emphasis: { label: { show: true }, itemStyle: { areaColor: null } },
      }],
    };
  }
};
