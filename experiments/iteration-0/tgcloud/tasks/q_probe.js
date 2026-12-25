// Задержка очереди: k-я задача пишет, когда её поставили и когда она началась.
import { kv } from 'sdk';
export default async function ({ runId, k }, ctx) {
  await kv.set(`q:${runId}:${k}`, { ...ctx.task, started: Date.now() / 1000 }, { ttl: 1209600 });
}
