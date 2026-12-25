// Шаг 2. Пределы развёрнутой задачи. Она умирает без ответа, поэтому пишет в kv
// последнюю пройденную отметку. steps ограничивает работу сверху.
import { kv, cache } from 'sdk';

export default async function ({ runId, kind, steps }) {
  const key = `lim:${runId}:${kind}`;
  const t0 = Date.now();
  let x = 1;
  const keep = [];
  await kv.set(key, { step: 0, elapsed: 0, done: false }, { ttl: 86400 });
  for (let s = 1; s <= steps; s++) {
    if (kind === 'wall') {
      for (let i = 0; i < 50; i++) await cache.get('tick'); // почти без вычислений
    } else if (kind === 'cpu') {
      for (let i = 0; i < 1e8; i++) x = (Math.imul(x, 1664525) + 1013904223) | 0;
    } else {
      for (let m = 0; m < 8; m++) { const a = new Uint8Array(1048576); for (let j = 0; j < a.length; j += 4096) a[j] = 1; keep.push(a); }
    }
    await kv.set(key, { step: s, elapsed: Date.now() - t0, done: s === steps, x: x & 1, mb: keep.length }, { ttl: 86400 });
  }
}
