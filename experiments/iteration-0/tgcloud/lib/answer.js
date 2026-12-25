// Шаг 5. Ответ бота при зависшей модели. Вместо модели медленный сервер (10 с).
import { api, fetch } from 'sdk';
import { now, withDeadline } from './clock.js';
import { embed } from './embed.js';
import { invert, tokenize, idf, partial } from './bm25.js';
import { DOCS } from './corpus20.js';

const HANG = 'https://httpbin.org/delay/10';
// Остальное до 3 с остаётся на отправку. При 2200 один ответ из 40 опоздал: sendMessage занял 1,2 с.
const BUDGET_MS = 1500;

function lexical(question) {
  const ix = invert(DOCS); const score = new Map();
  for (const t of new Set(tokenize(question))) {
    const p = ix.post.get(t); if (!p) continue;
    for (const [id, tf] of p) score.set(id, (score.get(id) ?? 0) + partial(idf(ix.n, p.size), tf, ix.len.get(id), ix.avgdl));
  }
  return [...score].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id]) => DOCS[id - 1][1]);
}
const list = (names) => names.map((n) => `• ${n}`).join('\n');

/** hang: 'embedding' или 'generation'. Время считаем от начала обработки до подтверждения отправки. */
export async function answer({ chatId, question, hang }) {
  const t0 = await now(); const left = () => t0 + BUDGET_MS - Date.now();
  const found = lexical(question);
  let text; let embedMs = null; let note = '';
  const e = await withDeadline(hang === 'embedding' ? fetch(HANG) : embed('bge', [question]), left());
  embedMs = (await now()) - t0;
  if (hang === 'embedding') {
    if (!e.timeout) note = e.error ? `вызов упал: ${e.error.message}` : 'вызов не завис';
    text = found.length ? `Поиск по смыслу недоступен, нашёл по словам:\n${list(found)}`
      : 'Поиск по смыслу сейчас недоступен, а по словам ничего не нашлось. Добавьте имя метода или код ошибки, например retry_after или 429.';
  } else {
    if (e.timeout || e.error) note = e.timeout ? 'эмбеддинг не успел' : `эмбеддинг упал: ${e.error.message.slice(0, 80)}`;
    const g = await withDeadline(fetch(HANG), Math.max(0, left()));
    if (!g.timeout) note += g.error ? ` генерация упала: ${g.error.message}` : ' генерация не зависла';
    text = `Ответ пока не готов. Подходящие разделы:\n${list(found.length ? found : ['Broadcasting to users'])}\nhttps://core.telegram.org/bots/api`;
  }
  const s = await now();
  const m = await api.sendMessage({ chat_id: chatId, text, link_preview_options: { is_disabled: true } });
  const end = await now();
  return { hang, total: end - t0, embedMs, sendMs: end - s, found: found.length, note: note.trim() || undefined, messageId: m.message_id };
}
