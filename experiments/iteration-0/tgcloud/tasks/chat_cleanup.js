// Удаляет из чата владельца ответы, которые отправил handler_sim (номера 3 и дальше).
import { api, kv } from 'sdk';

export default async function ({ from, prefix = 'live:r1:' }) {
  const chat_id = await kv.get('owner'); const { entries } = await kv.entries({ prefix, limit: 100 }); let deleted = 0;
  for (const [k, v] of entries) if (Number(k.split(':')[2]) >= from && v.messageId) { try { await api.deleteMessage({ chat_id, message_id: v.messageId }); deleted++; } catch {} }
  return { deleted };
}
