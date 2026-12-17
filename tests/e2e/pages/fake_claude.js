// A fake `window.claude` for the pages of a Claude artifact (tests/e2e/pages/claude_artifact.html,
// same_html_claude.html): `use("mcp")` gives a capability whose connector "Sales MCP" answers as run_queries, from
// two regions. listTools() answers as claude.ai does: { servers: [{ server, kind, authStatus, tools: [{ name,
// description }] }] }, the server of the artifact itself first. ?scenario=
// - cached (default): each watch replays figures kept by Claude (x1), then the fresh ones (x2) arrive;
// - approval: the watches fail with approval_required until a call (callTool) is made;
// - no-server: no connector of the page has run_queries;
// - null: claude.use("mcp") gives null (a copy of the page that cannot use connectors).
// A table-mode query is answered only with its view (a <source-view> of the page, sent as `view: { sql }`).
// window.fakeClaude records what the page asked.
(() => {
  const scenario = new URLSearchParams(location.search).get('scenario') || 'cached';
  const REGIONS = { North: 100, South: 50 };
  const record = window.fakeClaude = { watches: [], calls: [], lists: 0, open: 0, approved: false };

  function answer(spec, factor) {
    // A table of the page is a <source-view>: the server only knows it by the view sent with the query
    if (spec.mode === 'table' && !spec.view?.sql) {
      return { error: `Unknown table: ${spec.table}` };
    }
    const regions = Object.entries(REGIONS).filter(([region]) => !spec.filters?.region || [].concat(spec.filters.region).includes(region));
    const value = (amount) => Object.fromEntries((spec.measures || []).map((measure) => [measure, amount * factor]));
    const rows = spec.dimensions?.includes('region')
      ? regions.map(([region, amount]) => ({ region, ...value(amount) }))
      : [value(regions.reduce((sum, [, amount]) => sum + amount, 0))];
    const columns = [...(spec.dimensions || []), ...(spec.measures || [])].map((name) => ({ name }));
    return { columns, rows, meta: { computed_at: `2026-12-10T0${factor}:00:00Z` } };
  }
  const result = (input, factor, cache) => ({
    content: [{ type: 'text', text: 'ok' }],
    structuredContent: { answers: Object.fromEntries(Object.entries(input.queries).map(([id, spec]) => [id, { contract: 2, ...answer(spec, factor) }])) },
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
    async listTools() {
      record.lists += 1;
      const tool = (name) => ({ name, description: '', annotations: { readOnlyHint: true } });
      return {
        servers: [
          { server: 'artifacts_data', kind: 'artifact', authStatus: 'connected', tools: [tool('run_queries')] },
          { server: 'Calendar', authStatus: 'connected', tools: [tool('list_events')] },
          ...(scenario === 'no-server' ? [] : [{ server: 'Sales MCP', authStatus: 'unknown', tools: [tool('query_data'), tool('run_queries')] }]),
        ],
      };
    },
  };
  window.claude = { use: async (name) => (name === 'mcp' && scenario !== 'null' ? mcp : null) };
})();
