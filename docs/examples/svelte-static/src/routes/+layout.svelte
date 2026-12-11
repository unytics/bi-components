<script>
  import 'bi-components/layout.css';
  import '../app.css';
  // Imported here, by every page: it reads the folder of the library when the app starts (see the file)
  import '#lib/library.js';

  let { children } = $props();
</script>

<svelte:head>
  <title>BI Components in a SvelteKit app</title>
</svelte:head>

<main class="app">
  <h1>BI Components in a SvelteKit app</h1>
  <p class="about">The components in the app, as plain tags in Svelte. The browser answers: DuckDB-WASM on a CSV file and a file of measures. No server. <a href="https://github.com/unytics/bi-components/tree/main/docs/examples/svelte-static#how-it-works">How it works</a> · <a href="https://unytics.io/bi-components/examples/">All examples</a></p>
  {@render children()}
</main>
