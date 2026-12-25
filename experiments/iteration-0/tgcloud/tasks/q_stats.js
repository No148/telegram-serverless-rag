// Сколько крошечных задач стартовало и с какой задержкой.
import { kv } from 'sdk';
export default async function ({ runId }) {
  const late = []; let cursor;
  do { const r = await kv.entries({ prefix: `q:${runId}:`, limit: 100, ...(cursor && { cursor }) }); for (const [k, v] of r.entries) late.push([Math.round((v.started - v.run_at) * 100) / 100, k]); cursor = r.cursor; } while (cursor);
  late.sort((a, b) => a[0] - b[0]); const at = (p) => late[Math.max(0, Math.ceil(late.length * p) - 1)]?.[0];
  return { started: late.length, p50: at(0.5), p95: at(0.95), max: at(1), over5s: late.filter((x) => x[0] > 5) };
}
