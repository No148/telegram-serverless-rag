// Доставка итога в чат. Показываем только записанный итог, поэтому доставлять его можно повторно:
// правка сообщения тем же текстом ничего не меняет.
import { api } from 'sdk';
import { now } from './clock.js';
import { buttons } from './page.js';
import { rateable } from './rate.js';
import { final } from './render.js';
import { brief, confirm, delivered, messageId, pause } from './store.js';

const HANDLER_MS = 4000; // обработчик к этому времени уже завершён или оборван

/** Ждёт номер первого сообщения: модель может ответить раньше, чем обработчик его запишет.
 *  null: номера нет. Сбой чтения это не то же самое: новое сообщение оставило бы в чате прежнее обещание, поэтому бросаем ошибку. */
async function messageOf(id, until) {
  for (let bad = 0; ; await pause(200)) {
    try { const m = await messageId(id); bad = 0; if (m || (await now()) >= until) return m; }
    catch (e) { if (++bad >= 5 && (await now()) >= until) throw e; }
  }
}
const same = (e) => /message is not modified/i.test(`${e?.description ?? ''} ${e?.message ?? ''}`);
/** Заменяет первое сообщение. Если Telegram отверг правку (400), пробует без разметки, затем новым сообщением.
 *  При временном сбое нового не шлёт: ответ останется недоставленным, и сторож повторит правку. */
async function show(chatId, first, { html, plain }, keyboard) {
  const quiet = { chat_id: chatId, link_preview_options: { is_disabled: true }, ...keyboard }; const edit = { ...quiet, message_id: first };
  const ways = [
    ...(first ? [['edit', () => api.editMessageText({ ...edit, text: html, parse_mode: 'HTML' }), 3], ['editPlain', () => api.editMessageText({ ...edit, text: plain }), 3]] : []),
    ['send', () => api.sendMessage({ ...quiet, text: html, parse_mode: 'HTML' }), 1], ['sendPlain', () => api.sendMessage({ ...quiet, text: plain }), 1],
  ];
  const errors = [];
  for (const [way, go, tries] of ways) for (let left = tries; ; left--) {
    try { await go(); return { way, ...(errors.length && { errors }) }; }
    catch (e) {
      if (same(e)) return { way: 'same' };
      errors.push(`${way}: ${brief(e)}`); if (e?.code === 400) break;
      if (left === 1 || e?.code === 429 || e?.code === 403) return { way: null, errors };
      await pause(300);
    }
  }
  return { way: null, errors };
}

/** ans: записанный итог. own: его записал этот же запуск, значит, доставить его ещё никто не мог.
 *  Подтверждение пишем после отправки. Если оно не записалось, сторож отправит тот же текст ещё раз. */
export async function deliver(id, q, ans, { own }) {
  let log;
  try {
    if (!own && await delivered(id)) return { way: 'done' };
    log = await show(q.chatId, await messageOf(id, q.at + HANDLER_MS), final(q, ans), buttons(id, q.lang, { rate: rateable(id, q, ans) }));
  } catch (e) { return { way: null, errors: [brief(e)] }; }
  if (log.way) await confirm(id, q, log.way).catch(() => {});
  return { ...log, ...(!own && { repeated: true }) };
}
