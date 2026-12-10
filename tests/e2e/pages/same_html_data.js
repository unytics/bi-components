// The data of the same_html_* pages, for the contexts whose queries the page answers itself (embedDashboard, the MCP
// App): revenue of two regions, as fake_claude.js answers it (North 100, South 50).
(() => {
  const REGIONS = { North: 100, South: 50 };
  window.sameHtmlAnswer = (spec) => {
    const regions = Object.entries(REGIONS).filter(([region]) => !spec.filters?.region || [].concat(spec.filters.region).includes(region));
    const value = (amount) => Object.fromEntries((spec.metrics || []).map((metric) => [metric, amount]));
    const rows = spec.dimensions?.includes('region')
      ? regions.map(([region, amount]) => ({ region, ...value(amount) }))
      : [value(regions.reduce((sum, [, amount]) => sum + amount, 0))];
    return { rows, meta: {} };
  };
  // run_queries: { id: spec } -> the result of the tool
  window.sameHtmlRunQueries = (queries) => ({
    content: [{ type: 'text', text: 'answered' }],
    structuredContent: { answers: Object.fromEntries(Object.entries(queries).map(([id, spec]) => [id, window.sameHtmlAnswer(spec)])) },
  });
  // The fragment of same_html_plain.html, between its markers
  window.sameHtmlFragment = async () => {
    const page = await (await fetch(new URL('same_html_plain.html', document.baseURI))).text();
    return page.split('<!-- fragment -->\n')[1].split('<!-- /fragment -->')[0];
  };
})();
