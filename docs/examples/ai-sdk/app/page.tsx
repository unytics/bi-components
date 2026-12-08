'use client';
// The conversation: the text of the model, and a dashboard for each call of showDashboard that passed the validator
import { useChat } from '@ai-sdk/react';
import { useState } from 'react';
import { Dashboard } from '../components/Dashboard';

export default function Page() {
  const [input, setInput] = useState('');
  const { messages, sendMessage, status } = useChat();

  return (
    <main>
      <h1>Ask the orders</h1>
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
            return <p key={index} className="note">{part.state === 'output-available' ? 'Correcting the dashboard…' : 'Writing a dashboard…'}</p>;
          })}
        </div>
      ))}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (input.trim()) {
            sendMessage({ text: input });
            setInput('');
          }
        }}
      >
        <input value={input} onChange={(event) => setInput(event.target.value)} placeholder="Revenue by country and by channel this year" />
        <button type="submit" disabled={status !== 'ready'}>Ask</button>
      </form>
    </main>
  );
}
