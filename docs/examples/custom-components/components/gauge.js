// <acme-gauge measure="revenue" max="200000"></acme-gauge>: a measure against its maximum, as a gauge of ECharts.
export default () => ({
  tag: 'acme-gauge',
  type: 'echarts',
  summary: 'A measure against its maximum, as a gauge.',
  attributes: {
    measure: { required: true },
    max: { type: 'integer', default: 100, description: 'The end of the gauge.' },
  },
  render: ({ value, attrs }, { format }) => ({
    series: [{
      type: 'gauge', max: attrs.max, data: [{ value }], progress: { show: true },
      axisLabel: { formatter: (number) => format(number, { compact: true }) }, detail: { formatter: (number) => format(number) },
    }],
  }),
});
