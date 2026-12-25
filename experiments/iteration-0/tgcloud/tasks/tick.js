// Шаг 2. Чем сдвинуть замершие часы и сколько это стоит.
import { db, cache, kv } from 'sdk';

const work = (n) => { let x = 1; for (let i = 0; i < n; i++) x = (Math.imul(x, 1664525) + 1013904223) | 0; return x; };
const ticks = {
  none: async () => {},
  promise: async () => { await Promise.resolve(); },
  log: async () => { console.log('.'); },
  db: async () => { await db.get('SELECT 1 AS x'); },
  cache: async () => { await cache.get('tick'); },
  kv: async () => { await kv.get('tick'); },
};

export default async function ({ iterations = 2e8, samples = 50 }) {
  const out = {};
  for (const [name, tick] of Object.entries(ticks)) {
    await ticks.db();
    const a = Date.now();
    const x = work(iterations);
    await tick();
    const seen = Date.now() - a;            // сколько времени вычислений увидели часы
    await ticks.db();
    const real = Date.now() - a;            // то же, но с заведомо рабочим сдвигом
    const cost = [];
    if (name !== 'log') for (let i = 0; i < samples; i++) { const s = Date.now(); await tick(); cost.push(Date.now() - s); }
    cost.sort((p, q) => p - q);
    out[name] = { seen, real, p50: cost[samples >> 1], p95: cost[Math.floor(samples * 0.95)], max: cost[samples - 1], total: cost.reduce((p, q) => p + q, 0), x: x & 1 };
  }
  return out;
}
