// Шаг 5. Сколько исходящих запросов выполняется одновременно. Каждый длится около 1 с.
import { fetch } from 'sdk';
import { now } from '../lib/clock.js';

export default async function ({ count }) {
  const t0 = await now();
  const done = await Promise.all(Array.from({ length: count }, async () => {
    try { const r = await fetch('https://httpbin.org/delay/1'); await r.text(); return [r.status, (await now()) - t0]; } catch (e) { return [e.message, (await now()) - t0]; }
  }));
  return { count, done: done.map((d) => d.join(':')).sort() };
}
