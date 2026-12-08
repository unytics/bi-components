// The runtime of CopilotKit: one agent, with the instructions of lib/dashboard.mjs. The tool show_dashboard is a
// frontend tool (app/page.tsx): the agent calls it, the page checks the dashboard and draws it.
// MODEL is provider/model-name; the key is the one of the provider (OPENAI_API_KEY, ANTHROPIC_API_KEY...).
import { BuiltInAgent, CopilotRuntime, createCopilotRuntimeHandler } from '@copilotkit/runtime/v2';
import { INSTRUCTIONS } from '../../../../lib/dashboard.mjs';

let handler: ((request: Request) => Promise<Response>) | null = null;

function copilotkit(request: Request) {
  if (!process.env.MODEL) {
    return new Response('Set MODEL to provider/model-name: see the README', { status: 500 });
  }
  handler ||= createCopilotRuntimeHandler({
    runtime: new CopilotRuntime({
      // A dashboard with errors goes back to the model: a few corrections, then an answer
      agents: { default: new BuiltInAgent({ model: process.env.MODEL, prompt: INSTRUCTIONS, maxSteps: 5 }) },
    }),
    basePath: '/api/copilotkit',
  });
  return handler(request);
}

export const GET = copilotkit;
export const POST = copilotkit;
