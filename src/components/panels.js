// repeat-by="region" on bar, line and area charts (small multiples): one small chart per value, in a grid
// that wraps with the width of the page, with the same labels and the same value axis in every panel.
// The rows are those of breakdown-by (one query); `splitPanels` cuts them into panels, and the chart
// (`chartElement`, src/components/echarts.js) builds the option of each panel as it builds its own.

import { escapeHtml } from '../format.js';
import { parseReferences, sharedBounds, splitPanels } from './series.js';
import { labelKey as labelKeyOf, previousColumn } from '../answer.js';


// The style of the chart with repeat-by: `height` is the height of one panel.
export function panelsCss(height) {
  return `
    .bic-panels { display: grid; gap: var(--bic-gap, 1rem); grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr)); }
    .bic-panel { width: 100%; height: ${height}; min-width: 0; }
    .bic-panels-cut { font-size: .8125em; color: var(--bic-muted, inherit); margin-top: .3em; }
    .bic-panels-cut:empty { display: none; }
  `;
}


// Draws the answer `{ columns, rows, meta }` of `element` (a chart of chartElement) as panels. `echarts` is the library.
export function drawPanels(element, result, spec, echarts) {
  const { rows } = result;
  const repeat = element.repeat_by;
  const measures = spec.measures;
  const comparison = previousColumn(result, measures[0]);
  const compared = comparison && rows.some((row) => row[comparison] !== undefined) ? [comparison] : [];
  // Time series have no `by`: their periods are in the column date
  const labelKey = labelKeyOf(spec, element.by);
  const { panels, extent, cut } = splitPanels(rows, { repeat, labelKey, measures: [...measures, ...compared] });

  // The instances are kept while the panels are the same: a new selection only draws them again
  const key = JSON.stringify(panels.map((panel) => String(panel.value)));
  if (element.panels?.key !== key) {
    element.dispose_charts();
    const content = element.contentElement;
    content.innerHTML = `<div class="bic-panels">${panels.map(() => '<div class="bic-panel"></div>').join('')}</div><div class="bic-panels-cut"></div>`;
    const group = `bic-panels-${element.uid}`;
    const charts = Array.from(content.querySelectorAll('.bic-panel')).map((panel) => {
      const chart = element.init_chart(panel);
      chart.group = group;
      return chart;
    });
    // The tooltip and the pointer of one label show on every panel
    echarts.connect(group);
    element.panels = { key, group, charts };
    element.chart = charts[0];
  }
  element.contentElement.querySelector('.bic-panels-cut').innerHTML = cut ? escapeHtml(element.msg('chart.panels_cut', { shown: element.format_value(cut.shown), total: element.format_value(cut.total) })) : '';

  const references = parseReferences(element.getAttribute('reference')).map((reference) => reference.value);
  const bounds = sharedBounds(extent, references);
  const horizontal = element.hasAttribute('horizontal') && element.getAttribute('horizontal') !== 'false';
  panels.forEach((panel, index) => {
    const option = element.chart_option({ ...result, rows: panel.rows }, spec);
    if (typeof option?.then === 'function') {
      throw new Error(`<${element.localName}> with repeat-by draws with a render that returns its option at once, not one that waits (async).`);
    }
    shareValueAxis(option, horizontal ? 'xAxis' : 'yAxis', bounds);
    // A panel is narrow: labels that would overlap are left out
    const labelAxis = horizontal ? 'yAxis' : 'xAxis';
    option[labelAxis] = { ...option[labelAxis], axisLabel: { ...option[labelAxis].axisLabel, hideOverlap: true } };
    option.title = { text: String(panel.value ?? ''), left: 0, top: 0, textStyle: { fontSize: 13, fontWeight: 600 } };
    option.tooltip = { ...option.tooltip, trigger: 'axis' };
    if (option.legend?.show !== false) {
      option.legend = { ...option.legend, left: undefined, right: 0 };
    }
    element.panels.charts[index].setOption(option, true);
  });
}

// The first value axis of a panel: the bounds of every panel, and no name (the title of the panel is there)
function shareValueAxis(option, key, bounds) {
  const axes = [].concat(option[key]);
  const [first] = axes;
  if (first?.type !== 'value' || (first.min === 0 && first.max === 1)) {
    return;  // shares (stacked="percent") already go from 0 to 1
  }
  axes[0] = { ...first, min: bounds.min, max: bounds.max, name: undefined };
  option[key] = Array.isArray(option[key]) ? axes : axes[0];
}
