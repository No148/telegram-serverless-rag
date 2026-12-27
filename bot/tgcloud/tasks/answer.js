// Второй шаг: ответ модели. Задачу ставит lib/question.js. В чат ответ отправляем, Mini App прочитает его само.
import { now } from '../lib/clock.js';
import { deliver } from '../lib/delivery.js';
import { solve } from '../lib/question.js';
import { note } from '../lib/store.js';

export default async function ({ id }) {
  const r = await solve(id); if (!r) return;
  const { q, ans, own, log } = r; const before = await now();
  if (q.channel === 'chat' && ans) Object.assign(log, await deliver(id, q, ans, { own }));
  const end = await now(); await note(id, 'answer', { ...log, deliver: end - before, total: end - q.at });
}
