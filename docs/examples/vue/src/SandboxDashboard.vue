<script setup>
import { ref, watch } from 'vue';
import { SandboxedDashboard } from 'bi-components/vue';
import { LIBRARY, PROFILES, createResolveQuery } from './queries.js';
import html from './dashboard.html?raw';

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
</template>
