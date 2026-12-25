// Ставит 10 крошечных задач и считает отказы самой постановки.
import { tasks } from 'sdk';
export default async function ({ runId, n = 0 }) {
  const failed = [];
  for (let k = 0; k < 10; k++) try { await tasks.enqueue('q_probe', { runId, k: `${n}-${k}` }); } catch (e) { failed.push([k, e.type ?? e.name, String(e.message).slice(0, 120)]); }
  return { n, failed };
}
