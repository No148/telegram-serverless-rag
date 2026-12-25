// Шаг 8. Полный путь ответа в фоновой задаче: эмбеддинг вопроса, поиск по 2000 фрагментов, ответ модели.
// Поиск идёт по искусственным данным, поэтому модель получает готовые фрагменты того же размера.
import { fetch, kv } from 'sdk';
import { embed } from '../lib/embed.js';
import { search } from '../lib/hybrid.js';
import { generate } from '../lib/generate.js';
import { PARTS } from '../lib/sample8.js';
import { now } from '../lib/clock.js';

const Q = ['Какой наибольший срок ttl у значения в kv?', 'Чем cache отличается от kv?', 'Подробно опиши все методы kv и cache с примерами кода', 'Как безопасно увеличить счётчик? Приведи пример', 'Подробно объясни compareAndSwap и частые ошибки'];
export default async function ({ runId, k = 0, model = 'gptoss', max = 500 }) {
  for (let i = 0; i < Q.length; i++) {
    const rec = { model, max, i }; const t0 = await now();
    try {
      await embed('bge', [Q[i]]); const t1 = await now();
      const s = await search({ i: k * 5 + i, cfg: ['f32', 1024, 'blk'], ver: 1 }); const t2 = await now();
      const g = await generate(fetch, model, Q[i], PARTS, max); const t3 = await now();
      Object.assign(rec, { embed: t1 - t0, search: t2 - t1, generate: t3 - t2, total: t3 - t0, right: s.right, input: g.input, output: g.output, neurons: g.neurons, finish: g.finish });
    } catch (e) { rec.error = String(e.message).slice(0, 200); rec.total = (await now()) - t0; }
    await kv.set(`s8:${runId}:${k}:${i}`, rec, { ttl: 1209600 });
  }
}
