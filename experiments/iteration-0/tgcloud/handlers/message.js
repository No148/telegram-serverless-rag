// Итерация 0. Отвечает только владельцу, который привязал чат одноразовой ссылкой.
// "/hang вопрос" изображает зависший сервис эмбеддингов, "/slow вопрос" зависшую генерацию.
import { api, kv } from 'sdk';
import { answer } from '../lib/answer.js';
import { pageUrl } from '../lib/requests.js';
import bench from '../tasks/x7_query.js';

const RUN = 's6';
const WEEK = { ttl: 604800 };

async function once(key, code) { return code && code === (await kv.get(key)) && (await kv.delete(key)); }

export default async function (message, ctx) {
  if (message.chat.type !== 'private') return;
  const chatId = message.chat.id; const userId = message.from.id; const text = message.text ?? '';
  // Считаем доставки одного и того же сообщения
  const delivery = await kv.incr(`upd:${ctx.update.update_id}`, 1, { ttl: 86400 });
  if (text.startsWith('/start guest_')) {
    if (!(await once('guest', text.slice(13).trim()))) return;
    const id = await kv.get('req-last');
    await api.sendMessage({ chat_id: chatId, text: `Проверка доступа. Кнопка ведёт на чужой запрос №${id}, страница должна отказать.`, reply_markup: { inline_keyboard: [[{ text: 'Открыть чужой запрос', web_app: { url: pageUrl(id) } }]] } });
    return;
  }
  if (text.startsWith('/start ')) {
    if (!(await once('link', text.slice(7).trim()))) return;
    await kv.set('owner', userId);
    await api.sendMessage({ chat_id: chatId, text: 'Чат привязан. Задайте любой вопрос.' });
    return;
  }
  if (userId !== (await kv.get('owner')) || delivery > 1) return;
  if (!text || text === '/start') { await api.sendMessage({ chat_id: chatId, text: 'Напишите вопрос текстом, например: что делать с retry_after?' }); return; }

  if (text === '/bench') { // шаг 7.1: тот же поиск внутри обработчика
    const k = (await kv.incr('s7bench')) - 1;
    const r = await bench({ cfg: ['f32', 1024, 'blk'], ver: 10, per: 10, n: k % 10 });
    await kv.set(`s7:handler:${k}`, r, { ttl: 1209600 });
    await api.sendMessage({ chat_id: chatId, text: `Замер ${k + 1}: 10 запросов, верных ${r.right}, самый долгий ${Math.max(...r.rows.map((x) => x[6]))} мс` });
    return;
  }

  const [, command, rest] = text.match(/^\/(hang|slow)\s+([^]+)$/) ?? [];
  const n = await kv.incr('questions'); const key = `live:${RUN}:${n}`;
  const hang = command && { hang: 'embedding', slow: 'generation' }[command];
  await kv.set(key, { hang, stage: 'started' }, WEEK); // останется, если обработчик оборвут
  const r = await answer({ chatId, userId, question: rest ?? text, hang });
  await kv.set(key, { ...r, stage: 'finished' }, WEEK);
  await kv.set('req-last', r.requestId);
}
