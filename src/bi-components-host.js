// The source of dist/bi-components-host.js, which `npm run build` makes from it: embedDashboard,
// restrictFilters and validateTableSpec, for a Host that shows dashboards written by someone else.
//
// Import the built file, not this one:
//
//   import { embedDashboard, restrictFilters } from 'https://cdn.jsdelivr.net/npm/bi-components@1.7.0/dist/bi-components-host.js';
//   embedDashboard(container, { html, resolveQuery });
//
// Each frame loads the built bi-components.js next to it (one classic script: a frame never loads the modules
// of src/). `components` gives another address.
import { embedDashboard as embed, restrictFilters } from './connectors/host-bridge.js';
import { validateTableSpec } from './connectors/sql_compiler.js';
import { showMcpDashboard as showMcp } from './mcp_app.js';

const COMPONENTS = new URL('./bi-components.js', import.meta.url).href;

export function embedDashboard(container, options = {}) {
  return embed(container, { components: COMPONENTS, ...options });
}

// Table mode: before resolveQuery, the Host only makes the obvious checks (one expression each, no statement,
// no unsafe function). `validateTableSpec(spec, { sales: ['date', 'revenue'] })` also refuses any other table
// or column, for an engine that runs the expressions as they are.
export { restrictFilters, validateTableSpec };
// The selection in the address of the Host page, so a view can be shared as a link:
// embedDashboard(container, { html, resolveQuery, state: readUrlState(), onStateChange: writeUrlState }).
export { readUrlState, writeUrlState } from './url_state.js';

// The HTML of a dashboard, checked before it is shown: validateDashboard(html, { setup: 'sandbox', dictionary })
export { validateDashboard } from './validate.js';
// What the engine accepts, asked once ({ mode: 'capabilities' }), for validateDashboard(html, { capabilities }).
// null for an engine that does not answer: it keeps working, nothing more is checked.
export { fetchCapabilities } from './capabilities.js';

// MCP Apps: the interface of a dashboard in the conversation of an assistant. On the server, mcpAppResource
// writes its resource; on its page, showMcpDashboard shows each dashboard of the tool show_dashboard.
export function showMcpDashboard(container, options = {}) {
  return showMcp(container, { components: COMPONENTS, ...options });
}
export { mcpAppResource } from './mcp_app.js';

// The conversation loop: createConversation({ model, measures }).ask(question) returns a dashboard that passes
// validateDashboard, after at most two corrections. `model` is your function: no provider is built in.
export { createConversation, systemPrompt, dictionaryText, extractHtml, correctionMessage } from './conversation.js';

// What the viewer sees, as a short text for a model: describeView(dashboard.state, answers)
export { describeView } from './host_view.js';
