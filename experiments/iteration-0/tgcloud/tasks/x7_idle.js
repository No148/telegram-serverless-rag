// Шаг 7.1. Первый запрос после простоя: задачи стоят в очереди с шагом в минуту или больше.
import { kv } from 'sdk';
import { search } from '../lib/hybrid.js';
export default async function ({ runId, k }) {
  const r = await search({ i: 500 + k, cfg: ['f32', 1024, 'blk'], ver: 1 });
  await kv.set(`s7idle:${runId}:${k}`, { ms: r.ms, right: r.right, at: r.start }, { ttl: 1209600 });
}
