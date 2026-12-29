// Сообщения боту, только в личном чате. Кому отвечать, решает lib/access.js.
import { kv } from 'sdk';
import { allowed, configured } from '../lib/access.js';
import { receive, send } from '../lib/chat.js';
import { languageOf } from '../lib/llm_request.js';
import { LIMIT } from '../lib/question.js';
import { say } from '../lib/render.js';
import { report } from '../lib/store.js';

export default async function (message, ctx) {
  if (message.chat.type !== 'private' || !message.from) return;
  const chatId = message.chat.id; const text = (message.text ?? '').trim();
  if (!configured) { // владелец ещё не вписан: подсказываем человеку его же ID
    if (text.startsWith('/start')) await send(chatId, { html: `Бот ещё не настроен. Ваш Telegram ID: <code>${message.from.id}</code>` });
    return;
  }
  const lang = text && !text.startsWith('/') ? languageOf(text) : message.from.language_code === 'ru' ? 'ru' : 'en';
  let open; try { open = await allowed(message.from.id); } catch (e) { report(e); return void (await send(chatId, say(lang, 'broken'))); }
  // Закрыто: объясняем один раз в сутки, дальше молчим
  if (!open) { if (await kv.add(`closed:${message.from.id}`, 1, { ttl: 86400 })) await send(chatId, say(lang, 'closed')); return; }
  const update = ctx.update.update_id; if (!(await kv.add(`upd:${update}`, 1, { ttl: 86400 }))) return; // повторная доставка

  if (!text) return void (await send(chatId, say(lang, 'textOnly')));
  if (text.startsWith('/')) return void (await send(chatId, say(lang, 'start')));
  if ([...text].length > LIMIT) return void (await send(chatId, say(lang, 'tooLong')));
  try { await receive({ update, user: message.from.id, chatId, text }); }
  catch (e) { report(e); await send(chatId, say(lang, 'broken')); }
}
