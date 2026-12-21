// PROTOTYPE, the class form of ../components/gauge.js (docs/proto/classes-vs-objects.md).
// <my-gauge measure="revenue" max="200000"></my-gauge>: a measure against its maximum, as a gauge of ECharts.
// A function of the bases, as ../components/ are functions of nothing: a class needs its base when it is declared,
// which a file loaded before the library (BIComponentsReady) or in Node (--components) gets this way.
export default ({ EChartsElement }) => class MyGauge extends EChartsElement {
  static tag = 'my-gauge';
  static summary = 'A measure against its maximum, as a gauge.';
  static attributes = {
    measure: { required: true },
    max: { type: 'integer', default: 100, description: 'The end of the gauge.' },
  };

  static render({ value, attrs }, { format }) {
    return {
      series: [{
        type: 'gauge', max: attrs.max, data: [{ value }], progress: { show: true },
        axisLabel: { formatter: (number) => format(number, { compact: true }) }, detail: { formatter: (number) => format(number) },
      }],
    };
  }
};
