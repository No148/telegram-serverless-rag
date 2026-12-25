// Шаг 5. Серия ответов при зависшей модели. Сообщения после замера удаляются.
import { api, kv } from 'sdk';
import { answer } from '../lib/answer.js';

const Q = { embedding: ['что значит retry_after и 429', 'сколько ждать при рассылке'], generation: ['что значит retry_after', 'как писать от имени компании'] };

export default async function ({ runId, hang, part, count = 5 }) {
  const chatId = await kv.get('owner'); const out = [];
  for (let i = 0; i < count; i++) {
    try { const r = await answer({ chatId, question: Q[hang][i % 2], hang }); out.push(r); await api.deleteMessage({ chat_id: chatId, message_id: r.messageId }).catch(() => {}); }
    catch (e) { out.push({ error: e.message }); }
    await kv.set(`hang:${runId}:${hang}:${part}`, out, { ttl: 604800 });
  }
}
