// Шаг 5. Ответ бота при зависшей модели. Вместо модели медленный сервер (10 с).
import { api, fetch } from 'sdk';
import { now, withDeadline } from './clock.js';
import { embed } from './embed.js';
import { lexical } from './lexical.js';
import { createRequest, pageUrl } from './requests.js';

const HANG = 'https://httpbin.org/delay/10';
// Остальное до 3 с остаётся на отправку. При 2200 один ответ из 40 опоздал: sendMessage занял 1,2 с.
const BUDGET_MS = 1500;

const list = (found) => found.map((f) => `• ${f.title}`).join('\n');
const NOTHING = 'по словам ничего не нашлось. Добавьте имя метода или код ошибки, например retry_after или 429.';

/** hang: 'embedding', 'generation' или пусто. Время считаем от начала обработки до подтверждения отправки.
 *  userId передаёт обработчик: тогда запрос сохраняется до отправки, а под ответом появляется кнопка. */
export async function answer({ chatId, userId, question, hang }) {
  const t0 = await now(); const left = () => t0 + BUDGET_MS - Date.now();
  const found = lexical(question);
  let text; let embedMs; let note = '';
  if (!hang) {
    text = found.length ? `Нашёл по словам:\n${list(found)}` : `Увы, ${NOTHING}`;
  } else {
    const e = await withDeadline(hang === 'embedding' ? fetch(HANG) : embed('bge', [question]), left());
    embedMs = (await now()) - t0;
    if (hang === 'embedding') {
      if (!e.timeout) note = e.error ? `вызов упал: ${e.error.message}` : 'вызов не завис';
      text = found.length ? `Поиск по смыслу недоступен, нашёл по словам:\n${list(found)}` : `Поиск по смыслу сейчас недоступен, а ${NOTHING}`;
    } else {
      if (e.timeout || e.error) note = e.timeout ? 'эмбеддинг не успел' : `эмбеддинг упал: ${e.error.message.slice(0, 80)}`;
      const g = await withDeadline(fetch(HANG), Math.max(0, left()));
      if (!g.timeout) note += g.error ? ` генерация упала: ${g.error.message}` : ' генерация не зависла';
      text = `Ответ пока не готов. Подходящие разделы:\n${list(found.length ? found : [{ title: 'Broadcasting to users' }])}\nhttps://core.telegram.org/bots/api`;
    }
  }
  const b = await now();
  const requestId = userId ? await createRequest({ userId, question, found }) : undefined;
  const s = await now();
  const m = await api.sendMessage({
    chat_id: chatId, text: requestId ? `Запрос №${requestId}\n\n${text}` : text, link_preview_options: { is_disabled: true },
    ...(requestId && { reply_markup: { inline_keyboard: [[{ text: 'Почему этот результат?', web_app: { url: pageUrl(requestId) } }]] } }),
  });
  const end = await now();
  return { hang, requestId, total: end - t0, embedMs, saveMs: s - b, sendMs: end - s, found: found.length, note: note.trim() || undefined, messageId: m.message_id };
}
