// Пределы endpoint. Пишем отметки в kv, пока платформа не оборвёт запуск.
import { kv } from 'sdk';
import { now } from '../lib/clock.js';
import { requireOwner } from '../lib/requests.js';

export default async function ({ kind }, ctx) {
  await requireOwner(ctx);
  const t0 = await now(); const key = `lim:ep:${kind}:${t0}`; let x = 1; let next = 0;
  for (let step = 1; ; step++) {
    if (kind === 'cpu') for (let i = 0; i < 2e7; i++) x = (Math.imul(x, 1664525) + 1013904223) | 0;
    const elapsed = (await now()) - t0;
    if (elapsed > 40000) return { elapsed, step };
    if (kind === 'cpu' || elapsed >= next) { await kv.set(key, { elapsed, step, x: x & 1 }, { ttl: 14 * 86400 }); next = elapsed + 100; }
  }
}
