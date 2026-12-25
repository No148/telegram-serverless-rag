// Шаг 5. Обычные ответы, ошибки, потоковое чтение и срок ожидания.
import { fetch } from 'sdk';
import { now, withDeadline } from '../lib/clock.js';

const cases = {
  ok: async () => { const r = await fetch('https://httpbin.org/json'); return { status: r.status, keys: Object.keys(await r.json()) }; },
  notFound: async () => { const r = await fetch('https://httpbin.org/status/404'); return { status: r.status, ok: r.ok }; },
  badHost: async () => { const r = await fetch('https://no-such-host.invalid/'); return { status: r.status }; },
  stream: async () => { const r = await fetch('https://httpbin.org/drip?duration=2&numbytes=5&delay=0'); const at = []; const t = Date.now(); for await (const c of r.body) at.push([c.length, Date.now() - t]); return { status: r.status, at }; },
  deadline: async () => { const r = await withDeadline(fetch('https://httpbin.org/delay/10'), 2000); return { timeout: !!r.timeout, polls: r.polls, error: r.error?.message }; },
};

export default async function ({ name }) {
  const t = await now(); let out;
  try { out = await cases[name](); } catch (e) { out = { error: `${e?.name}: ${e?.message}` }; }
  return { name, ...out, ms: (await now()) - t };
}
