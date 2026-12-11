<script setup>
import { ref, watch } from 'vue';
import { SandboxedDashboard } from 'bi-components/vue';
import { LIBRARY, PROFILES, createResolveQuery } from './queries.js';
// A dashboard written by someone else (a model, another user): the app does not read it, it gives it to the frame
// The reference dashboard of the examples, as a model writes it (docs/examples/data)
import html from '../../data/dashboard.html?raw';

// The FastAPI server of the playground. On unytics.io it shares the address of this app; with `npm run dev`,
// vite.config.js forwards this path to it.
const QUERIES_URL = '../playground/api/queries';

const profile = ref('global_hq');
// One function for the life of the frame: it reads the current viewer
const resolveQuery = createResolveQuery(QUERIES_URL, () => ({ profile: profile.value }));
const components = new URL('bi-components.js', LIBRARY).href;

// Another viewer: the dashboard asks again, and the server answers with the rights of that viewer
const sandbox = ref(null);
watch(profile, (id) => sandbox.value?.dashboard?.setState({ variables: { profile: id }, filters: {} }));
</script>

<template>
  <main class="app">
    <h1>BI Components in a Vue app</h1>
    <p class="about">A dashboard written by someone else, in a sandboxed frame. The app is the Host: a FastAPI server answers every query, with the rights of the viewer. <a href="https://github.com/unytics/bi-components/tree/main/docs/examples/vue-sandbox#how-it-works">How it works</a> · <a href="https://unytics.io/bi-components/examples/">All examples</a></p>
    <div class="toolbar">
      <label>
        Viewing as
        <select v-model="profile">
          <option v-for="(text, id) in PROFILES" :key="id" :value="id">{{ text }}</option>
        </select>
      </label>
      <span class="note">Row-level security is applied by the server, not in the browser.</span>
    </div>
    <SandboxedDashboard
      ref="sandbox"
      :html="html"
      :resolve-query="resolveQuery"
      :components="components"
      :state="{ variables: { profile } }"
      lang="en"
      auto-height
      class="sandbox"
    />
  </main>
</template>
