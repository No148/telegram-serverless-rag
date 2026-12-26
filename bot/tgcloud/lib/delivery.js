// Доставка ответа. Текст решается один раз: его записывает тот, кто первым успел, ответ модели или сторож.
// Доставлять записанный текст можно повторно: правка сообщения тем же текстом ничего не меняет.
import { api, kv } from 'sdk';
import { now, withDeadline } from './clock.js';

export const DAY = { ttl: 86400 };
export const brief = (e) => String(e?.message ?? e).slice(0, 160);
export async function retry(go, times = 3) { for (let left = times; ; left--) try { return await go(); } catch (e) { if (left === 1) throw e; } }

/** Решение по вопросу: { text, status, cited } или { text, error }. После доставки вместо text стоит delivered. */
export const decision = (id) => retry(() => kv.get(`ans:${id}`, { consistent: true }));

const pause = (ms) => withDeadline(new Promise(() => {}), ms);
/** Ждёт номер первого сообщения: модель может ответить раньше, чем обработчик его запишет.
 *  null: номера нет. Сбой чтения это не то же самое: новое сообщение оставило бы в чате прежнее обещание, поэтому бросаем ошибку. */
async function messageOf(id, until) {
  for (let failed = 0; ; await pause(200)) {
    try { const m = await kv.get(`msg:${id}`, { consistent: true }); failed = 0; if (m || (await now()) >= until) return m; }
    catch (e) { if (++failed >= 5 && (await now()) >= until) throw e; }
  }
}
const same = (e) => /message is not modified/i.test(`${e?.description ?? ''} ${e?.message ?? ''}`);
/** Заменяет первое сообщение. Если Telegram отверг правку (400), пробует без разметки, затем новым сообщением.
 *  При временном сбое нового не шлёт: ответ останется недоставленным, и сторож повторит правку. */
async function show(chatId, messageId, { html, plain }) {
  const quiet = { chat_id: chatId, link_preview_options: { is_disabled: true } }; const edit = { ...quiet, message_id: messageId };
  const ways = [
    ...(messageId ? [['edit', () => api.editMessageText({ ...edit, text: html, parse_mode: 'HTML' }), 3], ['editPlain', () => api.editMessageText({ ...edit, text: plain }), 3]] : []),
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

/** Записывает решение, если его ещё нет. true: действует наше. При сбое базы повторяет до времени by. */
async function decide(id, wanted, by) {
  for (;; await pause(300)) try { return await kv.add(`ans:${id}`, wanted, DAY); } catch (e) { if ((await now()) >= by) throw e; }
}
/** Записывает решение и доставляет записанное. Без записи ничего не показываем: сторож не узнал бы о показанном ответе и затёр бы его.
 *  Подтверждение пишем после отправки. Если оно не записалось, сторож отправит тот же текст ещё раз.
 *  recordBy: до какого времени повторять запись, until: до какого ждать номер сообщения. */
export async function deliver(id, chatId, wanted, { recordBy, until }) {
  let own; let chosen; let log;
  try {
    own = await decide(id, wanted, recordBy); chosen = own ? wanted : await decision(id); if (!chosen || chosen.delivered) return { way: 'done' };
    log = await show(chatId, await messageOf(id, until), chosen.text);
  } catch (e) { return { way: null, errors: [`kv: ${brief(e)}`] }; }
  if (log.way) { const { text, ...rest } = chosen; await retry(() => kv.set(`ans:${id}`, { ...rest, delivered: true }, DAY)).catch(() => {}); }
  return { ...log, ...(!own && { repeated: true }) };
}
