// Шаг 7.1. Отбор цепочкой задач: одна задача даёт 10 запросов одной конфигурации.
// Конфигурации чередуются, чтобы изменение скорости платформы не досталось одной из них.
import { kv, tasks } from 'sdk';
import query from './x7_query.js';

export default async function ({ runId, list, at = 0, parts = 10, per = 10 }) {
  const part = Math.floor(at / list.length); if (part >= parts) return;
  const [ver, ...cfg] = list[at % list.length]; const key = `s7:${runId}:${ver}-${cfg.join('-')}:${part}`;
  await kv.set(`s7at:${runId}`, at, { ttl: 1209600 }); // с этого места можно продолжить, если цепочка оборвётся
  let r; try { r = await query({ cfg, ver, per, n: part }); } catch (e) { r = { error: String(e.message).slice(0, 200) }; }
  await kv.set(key, r, { ttl: 1209600 });
  // Первая цепочка молча оборвалась после записи результата, поэтому пишем, на чём остановились
  const step = `s7step:${runId}`; const TTL = { ttl: 1209600 };
  await kv.set(step, { at, stage: 'saved' }, TTL);
  for (let tryNo = 1; tryNo <= 3; tryNo++) {
    try { await tasks.enqueue('x7_sel', { runId, list, at: at + 1, parts, per }); await kv.set(step, { at, stage: 'queued', tryNo }, TTL); return; }
    catch (e) { await kv.set(`s7err:${runId}:${at}:${tryNo}`, { name: e.name, type: e.type, message: String(e.message).slice(0, 200), parameters: e.parameters }, TTL); }
  }
}
