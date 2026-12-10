// A fake `window.claude` for tests/e2e/pages/source_claude_mcp.html: `use("mcp")` gives a capability whose
// connector "Sales MCP" answers as run_queries, from two regions. ?scenario=
// - cached (default): each watch replays figures kept by Claude (x1), then the fresh ones (x2) arrive;
// - approval: the watches fail with approval_required until a call (callTool) is made;
// - none: no capability (a page outside claude.ai).
// window.fakeClaude records what the page asked.
(() => {
  const scenario = new URLSearchParams(location.search).get('scenario') || 'cached';
  const REGIONS = { North: 100, South: 50 };
  const record = window.fakeClaude = { watches: [], calls: [], open: 0, approved: false };

  function answer(spec, factor) {
    const regions = Object.entries(REGIONS).filter(([region]) => !spec.filters?.region || [].concat(spec.filters.region).includes(region));
    const value = (amount) => Object.fromEntries((spec.metrics || []).map((metric) => [metric, amount * factor]));
    const rows = spec.dimensions?.includes('region')
      ? regions.map(([region, amount]) => ({ region, ...value(amount) }))
      : [value(regions.reduce((sum, [, amount]) => sum + amount, 0))];
    return { rows, meta: { computed_at: `2026-12-10T0${factor}:00:00Z` } };
  }
  const result = (input, factor, cache) => ({
    content: [{ type: 'text', text: 'ok' }],
    structuredContent: { answers: Object.fromEntries(Object.entries(input.queries).map(([id, spec]) => [id, answer(spec, factor)])) },
    ...(cache ? { cache } : {}),
  });

  const mcp = {
    watchTool(server, tool, input, handler, options) {
      if (server !== 'Sales MCP' || tool !== 'run_queries') {
        throw { code: 'not_in_manifest', message: `${server} ${tool}` };
      }
      record.watches.push({ input, options });
      record.open += 1;
      let closed = false;
      const send = (event) => !closed && handler(event);
      if (scenario === 'approval' && !record.approved) {
        setTimeout(() => send({ type: 'error', error: { code: 'approval_required', message: 'Approval needed', server } }), 20);
      }
      else {
        setTimeout(() => send({ type: 'data', result: result(input, 1, { storedAt: Date.parse('2026-12-09T08:00:00Z'), revalidating: scenario === 'cached' }) }), 20);
        if (scenario === 'cached') {
          setTimeout(() => send({ type: 'data', result: result(input, 2, { storedAt: Date.now(), revalidating: false }) }), 400);
        }
      }
      return () => {
        closed = true;
        record.open -= 1;
      };
    },
    async callTool(server, tool, input) {
      record.calls.push({ server, tool, input });
      record.approved = true;
      return result(input, 1);
    },
    async invalidate() {},
  };
  if (scenario !== 'none') {
    window.claude = { use: async (name) => (name === 'mcp' ? mcp : null) };
  }
})();
