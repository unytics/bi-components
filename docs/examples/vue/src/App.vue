<script setup>
import { onBeforeUnmount, ref } from 'vue';
import StaticDashboard from './StaticDashboard.vue';
import SandboxDashboard from './SandboxDashboard.vue';

const MODES = {
  static: { label: 'Static', about: 'The components in the app, through bi-components/vue. The browser answers: DuckDB-WASM on a CSV file and a file of measures. No server.' },
  sandbox: { label: 'Sandbox', about: 'A dashboard written by someone else, in a sandboxed frame. The app is the Host: a FastAPI server answers every query, with the rights of the viewer.' },
};

// The mode is in the address (#sandbox), so a link opens it
const modeFromHash = () => (location.hash === '#sandbox' ? 'sandbox' : 'static');
const mode = ref(modeFromHash());
const follow = () => { mode.value = modeFromHash(); };
window.addEventListener('hashchange', follow);
onBeforeUnmount(() => window.removeEventListener('hashchange', follow));
</script>

<template>
  <main class="app">
    <header class="app-header">
      <h1>BI Components in a Vue app</h1>
      <nav class="modes" aria-label="Mode">
        <a v-for="({ label }, id) in MODES" :key="id" :href="`#${id}`" :aria-current="mode === id ? 'page' : undefined">{{ label }}</a>
      </nav>
    </header>
    <p class="about">{{ MODES[mode].about }}</p>
    <!-- One mode at a time: a page has one dashboard -->
    <StaticDashboard v-if="mode === 'static'" />
    <SandboxDashboard v-else />
  </main>
</template>
