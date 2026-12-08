'use client';
// A dashboard in its JSON form, drawn by embedDashboard in a sandboxed frame. Its queries go to /api/queries,
// one POST per render.
import { useEffect, useRef } from 'react';
import { embedDashboard } from '../../../../dist/bi-components-host.js';
import { resolveQuery } from '../lib/queries.mjs';

// The components the frame loads: the build of the repository, served by app/bi-components.js/route.ts
const COMPONENTS = '/bi-components.js';
const RESOURCES = [
  'https://cdn.jsdelivr.net/npm/daisyui@5.8.3/daisyui.css',
  'https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4.3.5/dist/index.global.js',
];

export function Dashboard({ json }: { json: unknown[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dashboard = embedDashboard(ref.current!, { json, components: COMPONENTS, resources: RESOURCES, resolveQuery: resolveQuery('/api/queries'), autoHeight: true });
    return () => dashboard.destroy();
  }, [json]);
  return <div ref={ref} className="dashboard" />;
}
