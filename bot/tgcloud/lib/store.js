// Записи вопроса в kv. Все, кроме own, живут сутки от вопроса, поздние записи и чтение срок не продлевают.
//   q:<id>         автор, канал, вопрос, язык, версия корпуса, метод, время поиска, 20 разделов и источники с фрагментами. До конца поиска поля sources нет
//   own:<id>       только ID автора, семь дней: по нему отличаем истёкший разбор от чужого
//   ans:<id>       итог для обоих каналов: { status: answer | none | null, text, cited, unknown? } или { status: failed, reason }. Не меняется
//   msg:<id>       только чат: номер первого сообщения
//   delivery:<id>  только чат: итог доставлен
import { kv } from 'sdk';
import { now, withDeadline } from './clock.js';
import { count, nameOf } from './stats.js';

export const DAY_MS = 86400e3;
/** Ошибка для журнала: имя, HTTP-статус, коды и метод Telegram. Текста нет намеренно: Cloudflare и Telegram могут процитировать в нём вопрос или ответ.
 *  Своим ошибкам, которые нужно различать в журнале, задаём code. */
export function brief(e) {
  const { name, status, code, type, method, codes = [] } = e ?? {}; const word = (x) => typeof x === 'string' && /^\w{1,40}$/.test(x); const known = (x) => Number.isInteger(x) || word(x);
  return [Number.isInteger(status) && `HTTP ${status}`, ...[code, type, ...codes].filter(known), word(method) && method].filter(Boolean).join(' ') || (word(name) ? name : 'Error');
}
/** То же в консоль, с файлом и строкой, где ошибка возникла. */
export const report = (e) => { const at = String(e?.stack ?? '').replace(String(e?.message ?? ''), '').match(/[\w-]+\.js:\d+/); console.error(brief(e), at?.[0] ?? ''); };
export const pause = (ms) => withDeadline(new Promise(() => {}), ms);
export async function retry(go, times = 3) { for (let left = times; ; left--) try { return await go(); } catch (e) { if (left === 1) throw e; } }

const FRESH = { consistent: true };
const rest = (q) => ({ ttl: Math.max(1, Math.ceil((q.expires - Date.now()) / 1000)) });

/** Журнал времени без текстов, трое суток: tasks/log читает его целиком. Его сбой не должен портить ответ. */
export const note = (id, step, value) => kv.set(`log:${id}:${step}`, value, { ttl: 3 * 86400 }).catch(() => {});

/** false: вопрос с таким ID уже есть. */
export const reserve = (id, q) => kv.add(`q:${id}`, q, rest(q));
export const own = (id, q) => kv.set(`own:${id}`, q.user, { ttl: 7 * 86400 }).catch(() => {});
export const owner = (id) => retry(() => kv.get(`own:${id}`));
export const save = (id, q) => retry(() => kv.set(`q:${id}`, q, rest(q)));
/** Записи до выделения общего сервиса были только у чата, срока и метода в них нет. Убрать, когда новая версия проработает сутки. */
const upgrade = (q) => (q && !q.channel ? { ...q, channel: 'chat', method: q.semantic ? 'dense' : 'bm25', expires: q.at + DAY_MS } : q);
export const question = async (id) => upgrade(await kv.get(`q:${id}`, FRESH));
export const decision = (id) => retry(() => kv.get(`ans:${id}`, FRESH));
/** Обычное чтение для опроса: запись может появиться с небольшой задержкой. fresh: последнее значение, такие чтения платформа ограничивает. */
export const peek = (id, fresh = false) => kv.getMany([`q:${id}`, `ans:${id}`], fresh ? FRESH : {});

/** Записывает итог, если его ещё нет, и возвращает действующий. Записавший добавляет итог в дневной счётчик, поэтому каждый вопрос считаем один раз.
 * При сбое базы повторяет до времени by через every мс. */
export async function decide(id, q, ans, by, every = 300) {
  for (;; await pause(every)) try { if (!(await kv.add(`ans:${id}`, ans, rest(q)))) break; await count(q.at, nameOf(ans)); return { ans, own: true }; } catch (e) { if ((await now()) >= by) throw e; }
  return { ans: await decision(id), own: false };
}

export const saveMessage = (id, q, messageId) => retry(() => kv.set(`msg:${id}`, messageId, rest(q)));
export const messageId = (id) => kv.get(`msg:${id}`, FRESH);
export const delivered = (id) => retry(() => kv.get(`delivery:${id}`, FRESH));
export const confirm = (id, q, way) => retry(() => kv.set(`delivery:${id}`, { way }, rest(q)));
