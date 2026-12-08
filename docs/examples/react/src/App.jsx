import { useEffect, useState } from 'react';
import StaticDashboard from './StaticDashboard.jsx';
import SandboxDashboard from './SandboxDashboard.jsx';

const MODES = {
  static: { label: 'Static', about: 'The components in the app, through bi-components/react. The browser answers: DuckDB-WASM on a CSV file and a file of measures. No server.' },
  sandbox: { label: 'Sandbox', about: 'A dashboard written by someone else, in a sandboxed frame. The app is the Host: a FastAPI server answers every query, with the rights of the viewer.' },
};

// The mode is in the address (#sandbox), so a link opens it
const modeFromHash = () => (location.hash === '#sandbox' ? 'sandbox' : 'static');

export default function App() {
  const [mode, setMode] = useState(modeFromHash);
  useEffect(() => {
    const follow = () => setMode(modeFromHash());
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);

  return (
    <main className="app">
      <header className="app-header">
        <h1>BI Components in a React app</h1>
        <nav className="modes" aria-label="Mode">
          {Object.entries(MODES).map(([id, { label }]) => (
            <a key={id} href={`#${id}`} aria-current={mode === id ? 'page' : undefined}>{label}</a>
          ))}
        </nav>
      </header>
      <p className="about">{MODES[mode].about}</p>
      {/* One mode at a time: a page has one dashboard */}
      {mode === 'static' ? <StaticDashboard /> : <SandboxDashboard />}
    </main>
  );
}
