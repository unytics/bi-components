// The runtime of CopilotKit: one agent, with the instructions of lib/dashboard.mjs. The tool show_dashboard is a
// frontend tool (components/Chat.tsx): the agent calls it, the page checks the dashboard and draws it.
// MODEL is provider/model-name; the key is the one of the provider (OPENAI_API_KEY, ANTHROPIC_API_KEY...).
// Without MODEL, the recorded model of lib/recorded.mjs answers the suggested questions: the rest is the same.
import { BuiltInAgent, CopilotRuntime, createCopilotRuntimeHandler } from '@copilotkit/runtime/v2';
import { INSTRUCTIONS } from '../../../../lib/dashboard.mjs';
import { recordedModel } from '../../../../lib/recorded.mjs';

let handler: ((request: Request) => Promise<Response>) | null = null;

function copilotkit(request: Request) {
  handler ||= createCopilotRuntimeHandler({
    runtime: new CopilotRuntime({
      // A dashboard with errors goes back to the model: a few corrections, then an answer
      agents: { default: new BuiltInAgent({ model: process.env.MODEL || recordedModel(), prompt: INSTRUCTIONS, maxSteps: 5 }) },
    }),
    // Next.js gives the route the address without the basePath of next.config.mjs
    basePath: '/api/copilotkit',
  });
  return handler(request);
}

export const GET = copilotkit;
export const POST = copilotkit;
