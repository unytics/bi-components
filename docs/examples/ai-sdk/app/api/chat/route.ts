// The chat: the model, its instructions and one tool, showDashboard. MODEL is a model of the AI Gateway
// (provider/model, with AI_GATEWAY_API_KEY); a provider package of the AI SDK works the same way.
// Without MODEL, the recorded model of lib/recorded.mjs answers the suggested questions: the rest is the same.
import { convertToModelMessages, createUIMessageStreamResponse, isStepCount, jsonSchema, streamText, tool, toUIMessageStream, type UIMessage } from 'ai';
import { DASHBOARD_TOOL, INSTRUCTIONS, showDashboard } from '../../../lib/dashboard.mjs';
import { recordedModel } from '../../../lib/recorded.mjs';

const tools = {
  showDashboard: tool({
    description: DASHBOARD_TOOL.description,
    inputSchema: jsonSchema<{ dashboard: unknown[]; title?: string }>(DASHBOARD_TOOL.inputSchema),
    execute: async (input) => showDashboard(input),
  }),
};

export async function POST(request: Request) {
  const { messages }: { messages: UIMessage[] } = await request.json();
  const result = streamText({
    model: process.env.MODEL || recordedModel(),
    instructions: INSTRUCTIONS,
    messages: await convertToModelMessages(messages),
    tools,
    // A dashboard with errors goes back to the model: a few corrections, then an answer
    stopWhen: isStepCount(5),
  });
  return createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream }) });
}
