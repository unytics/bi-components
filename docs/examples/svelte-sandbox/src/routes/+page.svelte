<script>
  import { resolve } from '$app/paths';
  import { LIBRARY } from '#lib/library.js';
  import { PROFILES, createResolveQuery } from '#lib/queries.js';
  // The reference dashboard of the examples, as a model writes it (docs/examples/data)
  import html from '../../../data/dashboard.html?raw';

  // The FastAPI server of the playground. On unytics.io it shares the address of this app; with `npm run dev`,
  // vite.config.js forwards this path to it.
  const QUERIES_URL = `${resolve('/')}../playground/api/queries`;

  let profile = $state('global_hq');
  // The function reads the viewer when a batch leaves: the frame is never created again for a new viewer
  const resolveQuery = createResolveQuery(QUERIES_URL, () => ({ profile }));

  // The dashboard embedDashboard returns: setState, load, print...
  let dashboard = $state.raw(null);

  // An attachment: runs in the browser when the <div> is in the page, and its cleanup when it leaves. The Host
  // module is imported here, not at the top, so prerendering never runs it.
  function sandbox(container) {
    let stopped = false;
    import('bi-components').then(({ embedDashboard }) => {
      if (stopped) {
        return;
      }
      dashboard = embedDashboard(container, {
        html,
        resolveQuery,
        // The bi-components.js the frame loads, with echarts.js and ssf.js next to it
        components: new URL('bi-components.js', LIBRARY).href,
        state: { variables: { profile } },
        lang: 'en',
        autoHeight: true,
      });
    });
    return () => {
      stopped = true;
      dashboard?.destroy();
      dashboard = null;
    };
  }

  // Another viewer: the dashboard asks again, and the server answers with the rights of that viewer
  $effect(() => {
    dashboard?.setState({ variables: { profile }, filters: {} });
  });
</script>

<div class="toolbar">
  <label>
    Viewing as
    <select bind:value={profile}>
      {#each Object.entries(PROFILES) as [id, label] (id)}
        <option value={id}>{label}</option>
      {/each}
    </select>
  </label>
  <span class="note">Row-level security is applied by the server, not in the browser.</span>
</div>
<div class="sandbox" {@attach sandbox}></div>
