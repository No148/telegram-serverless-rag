// Итерация 5.1. Присылает владельцу стенда кнопку на пробу хранилищ.
import { api, kv } from 'sdk';

export default async function () {
  const owner = await kv.get('owner');
  if (!owner) return { sent: false };
  await api.sendMessage({ chat_id: owner, text: 'Проба хранилищ Mini App. Эту же кнопку нажимайте после каждого перезапуска, на телефоне и в Desktop.',
    reply_markup: { inline_keyboard: [[{ text: 'Открыть пробу', web_app: { url: 'https://app9155181806.tgcloud.ai/storage/' } }]] } });
  return { sent: true, bot: (await api.getMe()).username };
}
