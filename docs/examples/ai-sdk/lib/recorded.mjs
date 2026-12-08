// Recorded mode: when no model is configured (no MODEL), app/api/chat/route.ts gives streamText this model in
// place of a real one. It replays recorded answers to a few suggested questions, step by step, as a model of the
// AI SDK streams them. Everything after the model is real: streamText, the tool showDashboard and its validator
// (the first dashboard of RECORDED[0] is refused, and corrected at the next step), the page, the sandboxed frame
// and the queries answered by DuckDB.
//
// The steps were written the way a model answers with the instructions of lib/dashboard.mjs. The tests of the
// repository check that each dashboard is refused or shown as recorded (tests/bridges_examples.test.mjs).

export const RECORDED = [
  {
    prompt: 'Revenue by country and by channel',
    steps: [
      // A measure that does not exist: the validator refuses it, the model reads the error and corrects it
      { title: 'Revenue by country and by channel', dashboard: [
        { tag: 'score-card', measure: 'turnover' },
        { tag: 'bar-chart', measure: 'turnover', by: 'country', 'breakdown-by': 'channel', stacked: true },
      ] },
      { title: 'Revenue by country and by channel', dashboard: [
        { tag: 'div', class: 'bic-row', children: [
          { tag: 'score-card', measure: 'revenue' },
          { tag: 'score-card', measure: 'orders' },
          { tag: 'score-card', measure: 'avg_order_value' },
        ] },
        { tag: 'div', class: 'bic-row', children: [
          { tag: 'bar-chart', measure: 'revenue', by: 'country', 'breakdown-by': 'channel', stacked: true, horizontal: true, 'sort-by': 'revenue', title: 'Revenue by country and channel' },
          { tag: 'pie-chart', measure: 'revenue', by: 'channel', title: 'Share of each channel' },
        ] },
      ] },
      'There was no measure called turnover: revenue is the one. Here is revenue by country, split by channel, with the share of each channel. Click a country or a channel to filter the other charts.',
    ],
  },
  {
    prompt: 'How are sales trending?',
    steps: [
      { title: 'Sales, the last 90 days', dashboard: [
        { tag: 'period-filter', presets: '90d,last_quarter,365d', default: '90d' },
        { tag: 'div', class: 'bic-row', children: [
          { tag: 'score-card', measure: 'revenue', compare: 'year' },
          { tag: 'score-card', measure: 'orders', compare: 'year' },
          { tag: 'score-card', measure: 'units', compare: 'year' },
        ] },
        { tag: 'line-chart', measure: 'revenue', time: 'week', compare: 'year', title: 'Weekly revenue vs last year' },
      ] },
      'Revenue, orders and units of the last 90 days, each compared with the same days last year, and the weekly revenue against last year. Change the period at the top to see another one.',
    ],
  },
  {
    prompt: 'Which categories sell best on the web?',
    steps: [
      { title: 'The web, by category', dashboard: [
        { tag: 'value-filter', dimension: 'country', type: 'select', label: 'Country' },
        { tag: 'div', class: 'bic-row', children: [
          { tag: 'bar-chart', measure: 'web_revenue', by: 'category', 'sort-by': 'web_revenue', title: 'Web revenue' },
          { tag: 'bar-chart', measure: 'web_share', by: 'category', 'sort-by': 'web_share', title: 'Share of revenue made on the web' },
        ] },
        { tag: 'data-table', by: 'category', measure: 'web_revenue,revenue,web_share', 'sort-by': 'web_revenue', title: 'Categories' },
      ] },
      'Web revenue by category, and the share of each category\'s revenue made on the web: a category can sell little online in total and still sell mostly online. Pick a country to see it there.',
    ],
  },
];

const NOT_RECORDED = 'No model runs here: this demo replays recorded answers to the suggested questions only. To ask your own, run the example with a model (see its README).';

const normalize = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const textOf = (message) => [].concat(message?.content || []).filter((part) => part?.type === 'text').map((part) => part.text).join(' ');

// What the recorded model says next: the recording of the last question of the user, at the step after the ones
// already in the prompt (one assistant message per step). A string is a text; an object, a call of showDashboard.
export function recordedStep(prompt) {
  const last = prompt.findLastIndex((message) => message.role === 'user');
  const recording = RECORDED.find(({ prompt: question }) => normalize(question) === normalize(textOf(prompt[last])));
  if (!recording) {
    return { step: NOT_RECORDED, id: `${last}-0` };
  }
  const done = prompt.slice(last + 1).filter((message) => message.role === 'assistant').length;
  return { step: recording.steps[Math.min(done, recording.steps.length - 1)], id: `${last}-${done}` };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const usage = { inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 0, text: 0, reasoning: 0 } };

// A language model of the AI SDK (specification v3, which streamText takes as it takes a provider's model) that
// streams the recorded step: a text word by word, or one call of the tool.
export function recordedModel({ toolName = 'showDashboard', delayMs = 30 } = {}) {
  return {
    specificationVersion: /** @type {const} */ ('v3'),
    provider: 'recorded',
    modelId: 'recorded',
    supportedUrls: {},
    async doGenerate() {
      throw new Error('The recorded model only streams');
    },
    async doStream({ prompt }) {
      const { step, id } = recordedStep(prompt);
      const stream = new ReadableStream({
        async start(controller) {
          controller.enqueue({ type: 'stream-start', warnings: [] });
          if (typeof step === 'string') {
            controller.enqueue({ type: 'text-start', id: `text-${id}` });
            for (const word of step.match(/\S+\s*/g)) {
              await wait(delayMs);
              controller.enqueue({ type: 'text-delta', id: `text-${id}`, delta: word });
            }
            controller.enqueue({ type: 'text-end', id: `text-${id}` });
            controller.enqueue({ type: 'finish', usage, finishReason: { unified: 'stop', raw: 'stop' } });
          }
          else {
            await wait(delayMs * 10);
            controller.enqueue({ type: 'tool-call', toolCallId: `call-${id}`, toolName, input: JSON.stringify(step) });
            controller.enqueue({ type: 'finish', usage, finishReason: { unified: 'tool-calls', raw: 'tool_calls' } });
          }
          controller.close();
        },
      });
      return { stream };
    },
  };
}
