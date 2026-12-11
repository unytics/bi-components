import { useEffect, useMemo, useRef, useState } from 'react';
import { SandboxedDashboard } from 'bi-components/react';
import { LIBRARY, PROFILES, createResolveQuery } from './queries.js';
// A dashboard written by someone else (a model, another user): the app does not read it, it gives it to the frame
// The reference dashboard of the examples, as a model writes it (docs/examples/data)
import html from '../../data/dashboard.html?raw';

// The FastAPI server of the playground. On unytics.io it shares the address of this app; with `npm run dev`,
// vite.config.js forwards this path to it.
const QUERIES_URL = '../playground/api/queries';

export default function App() {
  const [profile, setProfile] = useState('global_hq');
  const viewer = useRef(profile);
  viewer.current = profile;
  // One function for the life of the frame: it reads the viewer of the latest render
  const resolveQuery = useMemo(() => createResolveQuery(QUERIES_URL, () => ({ profile: viewer.current })), []);

  // Another viewer: the dashboard asks again, and the server answers with the rights of that viewer
  const dashboard = useRef(null);
  useEffect(() => {
    dashboard.current?.setState({ variables: { profile }, filters: {} });
  }, [profile]);

  return (
    <main className="app">
      <h1>BI Components in a React app</h1>
      <p className="about">A dashboard written by someone else, in a sandboxed frame. The app is the Host: a FastAPI server answers every query, with the rights of the viewer. <a href="https://github.com/unytics/bi-components/tree/main/docs/examples/react-sandbox#how-it-works">How it works</a> · <a href="https://unytics.io/bi-components/examples/">All examples</a></p>
      <div className="toolbar">
        <label>
          Viewing as
          <select value={profile} onChange={(event) => setProfile(event.target.value)}>
            {Object.entries(PROFILES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <span className="note">Row-level security is applied by the server, not in the browser.</span>
      </div>
      {/* --8<-- [start:embed] (a part shown by docs/examples/assemble.md) */}
      <SandboxedDashboard
        ref={dashboard}
        html={html}
        resolveQuery={resolveQuery}
        components={new URL('bi-components.js', LIBRARY).href}
        state={{ variables: { profile } }}
        lang="en"
        autoHeight
        className="sandbox"
      />
      {/* --8<-- [end:embed] */}
    </main>
  );
}
