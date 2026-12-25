// Шаг 5. Серия эмбеддингов вопроса в развёрнутой задаче, результат в kv.
import { kv } from 'sdk';
import { embed } from '../lib/embed.js';
import { now } from '../lib/clock.js';

const Q = ['Бот получил ошибку при рассылке, сколько ждать?', 'Как отправить фото с подписью?', 'How do I verify Mini App init data?', 'Чем webhook отличается от getUpdates?', 'Как писать клиентам от имени компании?'];

export default async function ({ runId, model, count = 20 }) {
  const ms = []; const errors = []; let dim = null;
  for (let i = 0; i < count; i++) {
    const t = await now();
    try { dim = (await embed(model, [`${Q[i % Q.length]} ${i}`])).vectors[0].length; ms.push((await now()) - t); } catch (e) { errors.push(e.message.slice(0, 120)); }
    await kv.set(`emb:${runId}:${model}`, { model, dim, count, ms, errors, done: i === count - 1 }, { ttl: 86400 });
  }
}
