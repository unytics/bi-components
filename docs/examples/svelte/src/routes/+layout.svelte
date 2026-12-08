<script>
  import 'bi-components/layout.css';
  import '../app.css';
  import { page } from '$app/state';
  import { resolve } from '$app/paths';
  // Imported here, by every page: it reads the folder of the library when the app starts (see the file)
  import '#lib/library.js';

  let { children } = $props();

  const MODES = [
    { path: '/', label: 'Static', about: 'The components in the app, as plain tags in Svelte. The browser answers: DuckDB-WASM on a CSV file and a file of measures. No server.' },
    { path: '/sandbox/', label: 'Sandbox', about: 'A dashboard written by someone else, in a sandboxed frame. The app is the Host: a FastAPI server answers every query, with the rights of the viewer.' },
  ];
  // One route per mode: a link opens it, and each one is a page of its own in the build
  const mode = $derived(MODES.find(({ path }) => page.url.pathname === resolve(path)) ?? MODES[0]);
</script>

<svelte:head>
  <title>BI Components in a SvelteKit app</title>
</svelte:head>

<main class="app">
  <header class="app-header">
    <h1>BI Components in a SvelteKit app</h1>
    <nav class="modes" aria-label="Mode">
      {#each MODES as { path, label } (path)}
        <a href={resolve(path)} aria-current={mode.path === path ? 'page' : undefined}>{label}</a>
      {/each}
    </nav>
  </header>
  <p class="about">{mode.about}</p>
  <!-- One mode at a time: a page has one dashboard -->
  {@render children()}
</main>
