// Итерация 0. Отвечает только владельцу, который привязал чат одноразовой ссылкой.
import { api, kv, tasks } from 'sdk';
import { answer } from '../lib/answer.js';
import { now } from '../lib/clock.js';

const RUN = 'r1';

export default async function (message, ctx) {
  const chatId = message.chat.id; const text = message.text ?? '';
  // Сколько раз платформа доставила одно и то же сообщение, если обработчик упал
  const delivery = await kv.incr(`upd:${ctx.update.update_id}`, 1, { ttl: 86400 });
  if (text.startsWith('/start ')) {
    const code = await kv.get('link');
    if (!code || text.slice(7).trim() !== code) return;
    await kv.delete('link'); await kv.set('owner', chatId);
    await api.sendMessage({ chat_id: chatId, text: 'Чат привязан. Около двух минут идут замеры: сообщения будут появляться и исчезать, это нормально. Когда закончится, задайте любой вопрос.' });
    let d = 1;
    for (const part of [0, 1, 2, 3]) for (const hang of ['embedding', 'generation']) { await tasks.enqueue('hang_series', { runId: RUN, hang, part }, { delay: d }); d += 14; }
    await tasks.enqueue('files', { runId: RUN, mb: 1 }, { delay: d }); await tasks.enqueue('files', { runId: RUN, mb: 10 }, { delay: d + 10 });
    // Предел времени обработчика: пишем отметки, пока платформа не оборвёт
    const t0 = await now();
    for (;;) { const e = (await now()) - t0; if (e > 40000) break; if (e % 100 < 3) await kv.set(`lim:${RUN}:handler:${delivery}`, { elapsed: e }, { ttl: 604800 }); }
    return;
  }
  if (chatId !== (await kv.get('owner')) || delivery > 1) return;
  const n = await kv.incr('questions');
  const key = `live:${RUN}:${n}`; const hang = n % 2 ? 'embedding' : 'generation';
  await kv.set(key, { hang, stage: 'started' }, { ttl: 604800 }); // останется, если обработчик оборвут
  await kv.set(key, { ...(await answer({ chatId, question: text, hang })), stage: 'finished' }, { ttl: 604800 });
}
