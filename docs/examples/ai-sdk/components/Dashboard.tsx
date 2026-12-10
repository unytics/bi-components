'use client';
// A dashboard in its JSON form, drawn by embedDashboard in a sandboxed frame. Its queries go to /api/queries,
// one POST per render.
import { useEffect, useRef } from 'react';
import { embedDashboard } from '../../../../dist/bi-components-host.js';
import { resolveQuery } from '../lib/queries.mjs';

// The components the frame loads, and layout.css, inter.woff2, echarts.js and ssf.js next to them: the build of the repository,
// served by app/bi-components/[file]/route.ts. BASE_PATH: the path the app is served under ('' locally).
const BASE = process.env.BASE_PATH || '';
const COMPONENTS = `${BASE}/bi-components/bi-components.js`;

export function Dashboard({ json }: { json: unknown[] }) {
  const ref = useRef<HTMLDivElement>(null);
  // --8<-- [start:embed] (a part shown by docs/examples/assemble.md)
  useEffect(() => {
    const dashboard = embedDashboard(ref.current!, { json, components: COMPONENTS, resolveQuery: resolveQuery(`${BASE}/api/queries`), autoHeight: true });
    return () => dashboard.destroy();
  }, [json]);
  // --8<-- [end:embed]
  return <div ref={ref} className="dashboard" />;
}
