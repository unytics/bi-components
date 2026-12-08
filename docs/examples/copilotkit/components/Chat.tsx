'use client';
// The chat of CopilotKit, and one frontend tool: show_dashboard. Its handler checks the HTML the model wrote and
// answers with the errors, or "shown"; its render draws a dashboard that was shown.
import { CopilotChat, CopilotKitProvider, useConfigureSuggestions, useFrontendTool } from '@copilotkit/react-core/v2';
import '@copilotkit/react-core/v2/styles.css';
import { z } from 'zod';
import { Dashboard } from './Dashboard';
import { DASHBOARD_TOOL, checkDashboard } from '../lib/dashboard.mjs';

// The path the app is served under (basePath of next.config.mjs): '' locally
const BASE = process.env.BASE_PATH || '';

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
      const check = checkDashboard(args);
      return check.shown
        ? <section>{args.title ? <h2>{args.title}</h2> : null}<Dashboard html={args.html} /></section>
        : <p className="note">Dashboard refused by the validator, sent back to the model. {check.text.split('\n').slice(1).join(' ')}</p>;
    },
  });
  return null;
}

// The questions the recorded model answers, as suggestions of the chat
function Suggestions({ prompts }: { prompts: string[] }) {
  useConfigureSuggestions({ suggestions: prompts.map((prompt) => ({ title: prompt, message: prompt })), available: 'always' }, [prompts]);
  return null;
}

// recorded: the questions the recorded model answers, when no model is configured
export function Chat({ recorded }: { recorded: string[] | null }) {
  return (
    <CopilotKitProvider runtimeUrl={`${BASE}/api/copilotkit`}>
      <DashboardTool />
      {recorded ? <Suggestions prompts={recorded} /> : null}
      <main>
        <h1>Ask the orders</h1>
        {recorded ? (
          <p className="recorded">
            <strong>Recorded answers.</strong> No model runs here: the answers of the model to the suggested questions
            were recorded. Everything after the model is live: the tool checks each dashboard (the first one is refused
            and corrected), the dashboard is drawn in a sandboxed frame, and its queries are answered by DuckDB on the
            server. To ask your own questions, <a href="https://github.com/unytics/bi-components/tree/main/docs/examples/copilotkit#run-it">run it with a model</a>.
          </p>
        ) : null}
        <CopilotChat />
      </main>
    </CopilotKitProvider>
  );
}
