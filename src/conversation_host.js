// The parts of a conversation that are tied to the sandbox, for a Host that shows the answers of a model whose tools
// are those of an MCP server of dashboards (bi_components.mcp, the loop of bi_components.agent):
//
//   - mountVisual(element, part, options): a `visual` part (a result of show_dashboard) in a sandboxed frame of its
//     own, its figures frozen in its HTML: it asks nothing, and its height is that of its content;
//   - mountArtifactPanel(element, settings): an `artifact` part (a result of save_artifact), live, in a panel with
//     Preview | Code, the versions and Copy. Its queries go to `resolveQuery`, with the rights of whoever looks.
//
// The parts are dicts the loop gives (see bi_components/agent.py):
//   { type: 'visual', title, html, version }   { type: 'artifact', id, version, title, html, url }
//
// The panel is plain elements of chat.css (also published as conversation.css): <bi-artifact-panel>,
// <bi-panel-header>, <bi-segmented>, <bi-panel-title>, <bi-versions>, <bi-panel-actions>, <bi-panel-body>,
// <bi-code-view>. Theme it with the --bic-* variables, or style the elements yourself. The dashboard only ever
// lives in the frame of embedDashboard: its HTML is never written in the page (the Code view shows it as text).
import { embedDashboard } from './bi-components-host.js';
import { extractViews } from './views.js';
import { withoutPageTags } from './page_tags.js';

// What a tag of a visual that cites no result shows: a visual asks nothing (as the MCP App)
export const FROZEN_MESSAGE = 'A visual of the conversation shows the results of query_data only (table="q_..."): ask for a live dashboard.';

const ICONS = {
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
};
export const icon = (path, size = 16, stroke = 1.75) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
export const escapeHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Colours of the Code view (<span data-token> of chat.css). The source is escaped first: shown as text, never run.
export function highlightHtml(source) {
  return escapeHtml(source)
    .replace(/(&lt;!--[\s\S]*?--&gt;)/g, '<span data-token="comment">$1</span>')
    .replace(/(&lt;\/?)([a-zA-Z][\w-]*)/g, '$1<span data-token="tag">$2</span>')
    .replace(/([\w-]+)=(&quot;[^&]*?&quot;)/g, '<span data-token="attr">$1</span>=<span data-token="string">$2</span>');
}

// A visual: embedDashboard with the HTML of the part, its height that of its content, and every query refused (its
// figures are in its HTML). `options` are those of embedDashboard (resources, lang, theme, css...).
export function mountVisual(element, part, options = {}) {
  if (!part || typeof part.html !== 'string') {
    throw new Error('mountVisual needs a visual part: { type: "visual", html, title }');
  }
  return embedDashboard(element, {
    title: part.title || 'Visual',
    autoHeight: true,
    ...options,
    html: part.html,
    resolveQuery: () => Promise.reject(new Error(FROZEN_MESSAGE)),
  });
}

const LABELS = {
  view: 'View',
  preview: 'Preview',
  code: 'Code',
  copy: 'Copy',
  previous: 'Previous version',
  next: 'Next version',
  empty: 'No dashboard yet',
  emptyText: 'No dashboard yet.',
  codeText: 'The HTML of the dashboard, as the model wrote it.',
  version: 'Version',
  of: 'of',
};

// The HTML the Code view shows and copies: without the lines that load the library, which the frame already has
const codeOf = (artifact) => withoutPageTags(artifact?.html).trim();

// The SQL of each <source-view> of a dashboard, by name: it stays in the Host, and goes with each query on its view
function viewsOf(html) {
  return Object.fromEntries(extractViews(html || '').views.map(({ name, sql, date_column: column }) => [name, { sql, ...(column ? { date_column: column } : {}) }]));
}

// The panel of a live artifact. `settings`:
//   - artifact: the part shown first ({ id, version, title, html }), or null;
//   - versions: the parts of every version of that artifact, oldest first (the arrows go through them);
//   - resolveQuery(spec, { artifact }): the queries of the dashboard; a query on a <source-view> of the artifact
//     carries its SQL (`view`), read here in the HTML (the frame never gets it), for your server to check and run;
//   - options: those of embedDashboard (resources, lang, state, outputs, downloads...);
//   - state(artifact, current): the state each artifact is loaded with (dateRange, variables), from the current one
//     of the frame; {} by default;
//   - labels: the texts (see LABELS); onVersion(artifact, index), onView(id), onCopy(text).
// Returns { element, header, actions, body, dashboard, artifact, view, show(artifact, versions, empty), setView(id), destroy() }.
// `empty` of show(null, [], { title, text }): what the panel says without an artifact, in place of labels.empty and
// labels.emptyText (an artifact no longer available, not found).
export function mountArtifactPanel(element, settings = {}) {
  const labels = { ...LABELS, ...settings.labels };
  const document = element.ownerDocument;
  const panel = element.localName === 'bi-artifact-panel' ? element : element.appendChild(document.createElement('bi-artifact-panel'));
  if (!panel.hasAttribute('role')) {
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'Dashboard');
  }
  const tabs = [{ id: 'preview', label: labels.preview }, { id: 'code', label: labels.code }];
  panel.innerHTML = `<bi-panel-header>
    <bi-segmented role="group" aria-label="${escapeHtml(labels.view)}">${tabs.map((tab) => `<button type="button" data-view="${escapeHtml(tab.id)}">${escapeHtml(tab.label)}</button>`).join('')}</bi-segmented>
    <bi-panel-title></bi-panel-title>
    <bi-versions>
      <button type="button" data-step="-1" title="${escapeHtml(labels.previous)}" aria-label="${escapeHtml(labels.previous)}">${icon(ICONS.left)}</button>
      <span></span>
      <button type="button" data-step="1" title="${escapeHtml(labels.next)}" aria-label="${escapeHtml(labels.next)}">${icon(ICONS.right)}</button>
    </bi-versions>
    <bi-panel-actions>
      <button type="button" data-copy title="${escapeHtml(labels.copy)}" aria-label="${escapeHtml(labels.copy)}">${icon(ICONS.copy)}<span class="bic-long">${escapeHtml(labels.copy)}</span></button>
    </bi-panel-actions>
  </bi-panel-header>
  <bi-panel-body>
    <div data-view="preview"></div>
    <bi-code-view data-view="empty" hidden><p>${escapeHtml(labels.emptyText)}</p></bi-code-view>
    <bi-code-view data-view="code" hidden><p>${escapeHtml(labels.codeText)}</p><pre></pre></bi-code-view>
  </bi-panel-body>`;
  const header = panel.querySelector('bi-panel-header');
  const body = panel.querySelector('bi-panel-body');
  const part = (selector) => panel.querySelector(selector);

  let current = { artifact: null, versions: [], index: -1, empty: null };
  let view = 'preview';
  // The key of the artifact in the frame. null at first: a panel without a dashboard writes nothing in its frame. A
  // first, empty document followed by the dashboard in the same task left the frame blank in desktop Chrome (two
  // srcdoc a few milliseconds apart in a sandboxed frame: the second one never showed)
  let loaded = null;
  let views = {};  // the SQL of the <source-view> elements of the artifact shown

  const dashboard = embedDashboard(part('bi-panel-body > [data-view="preview"]'), {
    ...settings.options,
    resolveQuery(spec) {
      const artifact = current.artifact;
      const query = spec?.mode === 'table' && Object.hasOwn(views, spec.table) ? { ...spec, view: views[spec.table] } : spec;
      return settings.resolveQuery ? settings.resolveQuery(query, { artifact }) : Promise.reject(new Error('This panel answers no query'));
    },
  });

  const shownView = () => (current.artifact ? view : 'empty');

  function render() {
    const { artifact, versions, index } = current;
    const shown = shownView();
    part('bi-panel-title').textContent = artifact ? artifact.title : current.empty?.title ?? labels.empty;
    part('bi-code-view[data-view="empty"] > p').textContent = current.empty?.text ?? labels.emptyText;
    part('bi-versions > span').innerHTML = artifact
      ? `<span class="bic-long">${escapeHtml(labels.version)} </span>${escapeHtml(artifact.version)}<span class="bic-long"> ${escapeHtml(labels.of)} </span><span class="bic-short"> / </span>${escapeHtml(versions.at(-1)?.version ?? artifact.version)}`
      : '';
    part('bi-versions [data-step="-1"]').disabled = !artifact || index <= 0;
    part('bi-versions [data-step="1"]').disabled = !artifact || index >= versions.length - 1;
    part('bi-code-view[data-view="code"] > pre').innerHTML = artifact ? highlightHtml(codeOf(artifact)) : '';
    for (const button of part('bi-segmented').children) {
      button.setAttribute('aria-pressed', String(button.dataset.view === shown));
    }
    for (const item of body.children) {
      item.hidden = item.dataset.view !== shown;  // the frame stays mounted: the dashboard is never reloaded
    }
    // There is text to copy in the Code view
    part('[data-copy]').hidden = shown !== 'code';
    const key = artifact ? `${artifact.id}:${artifact.version}` : null;
    if (loaded !== key) {
      // Another dashboard: the frame document is replaced, the selection reset, late answers dropped
      loaded = key;
      views = viewsOf(artifact?.html);
      dashboard.load(artifact?.html || '', artifact ? (settings.state?.(artifact, dashboard.state) || {}) : {});
    }
  }

  function show(artifact = null, versions = null, empty = null) {
    const list = artifact ? (versions?.length ? versions : [artifact]) : [];
    const index = artifact ? Math.max(list.findIndex((item) => item === artifact || (item.id === artifact.id && item.version === artifact.version)), 0) : -1;
    current = { artifact: artifact ? list[index] : null, versions: list, index, empty: artifact ? null : empty };
    render();
  }

  // The queries of the dashboard asked again: its frame loaded anew, on the selection and the view of now
  function refresh() {
    if (!current.artifact) { return; }
    const { filters, dateRange, options, view: values } = dashboard.state;
    dashboard.load(current.artifact.html || '', JSON.parse(JSON.stringify({ filters, dateRange, options, view: values })));
  }

  function setView(id) {
    if (!['preview', 'code'].includes(id)) {
      throw new Error(`mountArtifactPanel has no view "${id}"`);
    }
    view = id;
    render();
    settings.onView?.(id);
  }

  function copy() {
    const text = codeOf(current.artifact);
    if (settings.onCopy) {
      settings.onCopy(text);
    }
    else {
      navigator.clipboard?.writeText(text);
    }
  }

  const onClick = (event) => {
    const target = event.target.closest('button');
    if (!target || target.disabled || !header.contains(target)) {
      return;
    }
    if (target.dataset.view && target.parentElement.localName === 'bi-segmented') {
      setView(target.dataset.view);
    }
    else if (target.dataset.step && current.artifact) {
      const index = Math.min(Math.max(current.index + Number(target.dataset.step), 0), current.versions.length - 1);
      current = { ...current, index, artifact: current.versions[index] };
      render();
      settings.onVersion?.(current.artifact, index);
    }
    else if (target.hasAttribute('data-copy')) {
      copy();
    }
  };
  panel.addEventListener('click', onClick);
  show(settings.artifact || null, settings.versions || null);

  return {
    element: panel,
    header,
    actions: part('bi-panel-actions'),
    body,
    dashboard,
    get artifact() {
      return current.artifact;
    },
    get versions() {
      return current.versions;
    },
    // The view chosen; `shownView` is the one on screen ('empty' without an artifact)
    get view() {
      return view;
    },
    get shownView() {
      return shownView();
    },
    show,
    setView,
    refresh,
    render,
    destroy() {
      panel.removeEventListener('click', onClick);
      dashboard.destroy();
      panel.replaceChildren();
    },
  };
}
