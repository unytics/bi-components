'use client';
// The chat of CopilotKit, and one frontend tool: show_dashboard. Its handler checks the HTML the model wrote and
// answers with the errors, or "shown"; its render draws a dashboard that was shown.
import { CopilotChat, CopilotKitProvider, useFrontendTool } from '@copilotkit/react-core/v2';
import '@copilotkit/react-core/v2/styles.css';
import { z } from 'zod';
import { Dashboard } from '../components/Dashboard';
import { DASHBOARD_TOOL, checkDashboard } from '../lib/dashboard.mjs';

function DashboardTool() {
  useFrontendTool({
    ...DASHBOARD_TOOL,
    parameters: z.object({
      html: z.string().describe('The HTML of the dashboard'),
      title: z.string().optional().describe('A short title'),
    }),
    handler: async ({ html }) => checkDashboard({ html }).text,
    render: ({ args, status }) => {
      if (status !== 'complete') {
        return <p className="note">Writing a dashboard…</p>;
      }
      // The handler ran on the same arguments: shown only when they passed the validator
      return checkDashboard(args).shown
        ? <section>{args.title ? <h2>{args.title}</h2> : null}<Dashboard html={args.html} /></section>
        : <p className="note">Correcting the dashboard…</p>;
    },
  });
  return null;
}

export default function Page() {
  return (
    <CopilotKitProvider runtimeUrl="/api/copilotkit">
      <DashboardTool />
      <main>
        <h1>Ask the orders</h1>
        <CopilotChat />
      </main>
    </CopilotKitProvider>
  );
}
