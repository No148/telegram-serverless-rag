// Шаг 5. Медленный сервер из развёрнутой задачи: кто и когда прерывает ожидание.
import { fetch, kv } from 'sdk';
import { now } from '../lib/clock.js';

export default async function ({ runId, name, url }) {
  const key = `slow:${runId}:${name}`; const t = await now();
  await kv.set(key, { name, state: 'started' }, { ttl: 86400 });
  let out;
  try { const r = await fetch(url); out = { status: r.status, body: (await r.text()).slice(0, 60) }; } catch (e) { out = { error: `${e?.name}: ${e?.message}` }; }
  await kv.set(key, { name, state: 'finished', ...out, ms: (await now()) - t }, { ttl: 86400 });
}
