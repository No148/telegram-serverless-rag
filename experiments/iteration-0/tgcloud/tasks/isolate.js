// Шаг 2. Сохраняется ли состояние модуля между запусками.
// Пишет в kv, если передан runId: у развёрнутой задачи возвращаемое значение не видно.
import { kv } from 'sdk';

const isolateId = Math.random().toString(36).slice(2, 10);
const bornAt = Date.now();
let hits = 0;

export default async function ({ runId, n = 0, holdIterations = 0 }) {
  const startedAt = Date.now();
  hits++;
  const mine = hits;
  let x = 1;
  for (let i = 0; i < holdIterations; i++) x = (Math.imul(x, 1664525) + 1013904223) | 0;
  const rec = { n, isolateId, hits: mine, bornAt, startedAt, endedAt: Date.now(), x: x & 1 };
  if (runId) await kv.set(`iso:${runId}:${String(n).padStart(3, '0')}`, rec, { ttl: 86400 });
  return rec;
}
