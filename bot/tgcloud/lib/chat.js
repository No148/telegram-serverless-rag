// Вопрос из чата: сразу отправляет найденные разделы. Ответом их заменит задача answer.
import { api } from 'sdk';
import { now } from './clock.js';
import { buttons } from './page.js';
import { ask } from './question.js';
import * as view from './render.js';
import { brief, note, saveMessage } from './store.js';

/** more: дополнительные поля сообщения, например кнопка. */
export const send = (chatId, { html }, more = {}) => api.sendMessage({ chat_id: chatId, text: html, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...more });

/** update: номер обновления Telegram, он не повторяется. Доступ уже проверил обработчик сообщения. */
export async function receive({ update, user, chatId, text }) {
  const about = {}; const r = await ask({ user, channel: 'chat', key: String(update), text, chatId, admitted: true }, about);
  if (r.repeated) return;
  if (r.reason === 'personal') { await send(chatId, view.say(r.lang, 'personal')); return; }
  if (r.state === 'empty') { await send(chatId, view.say(r.lang, 'nothing')); return; }
  if (!r.sources) throw new Error(`вопрос не принят: ${r.state}`);
  const { log } = about; const before = await now(); let shown = false;
  try {
    const m = await send(chatId, view.found(r.lang, r.sources, { semantic: r.method !== 'bm25', queued: about.promised }), buttons(r.id, r.lang)); shown = true;
    await saveMessage(r.id, about.q, m.message_id); // без номера обещание нечем заменить
  } catch (error) { if (!shown && !about.started) throw error; log.sendError = brief(error); }
  const end = await now(); await about.settle(); await note(r.id, 'first', { ...log, send: end - before, total: end - log.at });
}
