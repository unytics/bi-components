// The page: the chat, and, without a model (no MODEL), the questions whose answers are recorded
import { connection } from 'next/server';
import { Chat } from '../components/Chat';
import { RECORDED } from '../lib/recorded.mjs';

export default async function Page() {
  await connection();  // MODEL is read when the page is asked for, not when it is built
  return <Chat recorded={process.env.MODEL ? null : RECORDED.map(({ prompt }) => prompt)} />;
}
