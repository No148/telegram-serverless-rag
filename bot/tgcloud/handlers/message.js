// Сообщения боту. Пока бот закрыт: отвечает только владельцу и только в личном чате.
import { kv } from 'sdk';
import { languageOf } from '../lib/llm_request.js';
import { receive, send } from '../lib/question.js';
import { say } from '../lib/render.js';
import { OWNER_ID } from '../lib/secrets.js';

const LIMIT = 1000; // знаков в вопросе

export default async function (message, ctx) {
  if (message.chat.type !== 'private' || !message.from) return;
  const chatId = message.chat.id; const text = (message.text ?? '').trim(); const owner = Number(OWNER_ID);
  if (!(Number.isSafeInteger(owner) && owner > 0)) { // владелец ещё не вписан: подсказываем человеку его же ID
    if (text.startsWith('/start')) await send(chatId, { html: `Бот ещё не настроен. Ваш Telegram ID: <code>${message.from.id}</code>` });
    return;
  }
  if (message.from.id !== owner) return;
  const id = ctx.update.update_id; if (!(await kv.add(`upd:${id}`, 1, { ttl: 86400 }))) return; // повторная доставка

  const lang = text && !text.startsWith('/') ? languageOf(text) : message.from.language_code === 'ru' ? 'ru' : 'en';
  if (!text) return void (await send(chatId, say(lang, 'textOnly')));
  if (text.startsWith('/')) return void (await send(chatId, say(lang, 'start')));
  if ([...text].length > LIMIT) return void (await send(chatId, say(lang, 'tooLong')));
  try { await receive({ id, chatId, question: text }); }
  catch (e) { console.error(e); await send(chatId, say(lang, 'broken')); }
}
