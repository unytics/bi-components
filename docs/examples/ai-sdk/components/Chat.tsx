'use client';
// The conversation: the text of the model, and a dashboard for each call of showDashboard that passed the validator
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import { useState } from 'react';
import { Dashboard } from './Dashboard';

// The path the app is served under (basePath of next.config.mjs): '' locally
const BASE = process.env.BASE_PATH || '';
const transport = new DefaultChatTransport({ api: `${BASE}/api/chat` });

// recorded: the questions the recorded model answers, when no model is configured
export function Chat({ recorded }: { recorded: string[] | null }) {
  const [input, setInput] = useState('');
  const { messages, sendMessage, status } = useChat({ transport });
  const ask = (text: string) => {
    if (text.trim() && status === 'ready') {
      sendMessage({ text });
      setInput('');
    }
  };

  return (
    <main>
      <h1>Ask the orders</h1>
      {recorded ? (
        <div className="recorded">
          <p>
            <strong>Recorded answers.</strong> No model runs here: the answers of the model to these questions were
            recorded. Everything after the model is live: the tool checks each dashboard (the first one below is refused
            and corrected), the dashboard is drawn in a sandboxed frame, and its queries are answered by DuckDB on the
            server. To ask your own questions, <a href="https://github.com/unytics/bi-components/tree/main/docs/examples/ai-sdk#run-it">run it with a model</a>.
          </p>
          <div className="suggestions">
            {recorded.map((prompt) => <button key={prompt} type="button" onClick={() => ask(prompt)} disabled={status !== 'ready'}>{prompt}</button>)}
          </div>
        </div>
      ) : null}
      {messages.map((message) => (
        <div key={message.id} className={`message ${message.role}`}>
          {message.parts.map((part, index) => {
            if (part.type === 'text') {
              return <p key={index}>{part.text}</p>;
            }
            if (part.type !== 'tool-showDashboard') {
              return null;
            }
            // The input of the call is the dashboard; its output says whether it passed the validator
            if (part.state === 'output-available' && (part.output as { shown: boolean }).shown) {
              const { dashboard, title } = part.input as { dashboard: unknown[]; title?: string };
              return (
                <section key={index}>
                  {title ? <h2>{title}</h2> : null}
                  <Dashboard json={dashboard} />
                </section>
              );
            }
            if (part.state === 'output-error') {
              return <p key={index} className="note">{part.errorText}</p>;
            }
            if (part.state === 'output-available') {
              const { errors } = part.output as { errors?: string[] };
              return <p key={index} className="note">Dashboard refused by the validator, sent back to the model: {errors?.join('; ')}</p>;
            }
            return <p key={index} className="note">Writing a dashboard…</p>;
          })}
        </div>
      ))}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          ask(input);
        }}
      >
        <input value={input} onChange={(event) => setInput(event.target.value)} placeholder={recorded ? recorded[0] : 'Revenue by country and by channel this year'} />
        <button type="submit" disabled={status !== 'ready'}>Ask</button>
      </form>
    </main>
  );
}
