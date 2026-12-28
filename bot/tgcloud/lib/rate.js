// Оценка ответа: «полезно» или «не помогло». Общая для чата и Mini App.
//   rate:<id>  { good, lang, channel, state, update }  30 дней с последней оценки. Вопроса, ответа и ID автора в записи нет
//   update     только чат: номер обновления с последним нажатием. По нему видно и повтор, и нарушенный порядок доставки
import { kv } from 'sdk';
import { ID, open, view } from './question.js';
import { count } from './stats.js';
import { owner } from './store.js';

const KEEP = { ttl: 30 * 86400 }; const is = (state) => ({ state }); const nameOf = (good) => (good ? 'good' : 'bad');
/** Оценивать есть что только у ответа и отказа. У сбоя и пустой выдачи кнопок нет. */
export const rateable = (id, q, ans) => ['answer', 'refusal'].includes(view(id, q, ans).state);

/** good: true или false. Ставит и меняет только автор, пока вопрос хранится, режим доступа не важен.
 *  update: номер обновления Telegram, номера растут. Нажатие не новее записанного это повторная доставка, оно оценку не меняет (repeated).
 *  good при повторе может быть прежней оценкой: чтение обычное, показывать её нельзя.
 *  Номер пишется вместе с оценкой, поэтому неудачную запись повторить можно.
 *  Состояния: rated, invalid (не ID или не оценка), expired (свой вопрос, срок вышел), unknown (чужой, не существует или оценивать нечего). */
export async function rate({ user, id, good, update }) {
  if (typeof id !== 'string' || !ID.test(id) || typeof good !== 'boolean') return is('invalid');
  // Кнопку могли нажать сразу после ответа, когда обычное чтение ещё не видит его или видит вопрос без разделов
  let found = await open(id, user); if (!found?.ans || !found.q.sources) found = await open(id, user, true);
  if (!found) return is(user && (await owner(id)) === user ? 'expired' : 'unknown');
  const { q, ans } = found; if (!rateable(id, q, ans)) return is('unknown');

  const key = `rate:${id}`; const base = { good, lang: q.lang, channel: q.channel, state: view(id, q, ans).state }; let was = await kv.get(key);
  for (let left = 5; left; left--) {
    if (update !== undefined && was?.update >= update) return { state: 'rated', good: was.good, lang: q.lang, repeated: true };
    const last = update ?? was?.update; const next = { ...base, ...(last !== undefined && { update: last }) };
    // Пишем и ту же оценку: обычное чтение могло отстать. Счётчик меняет только удачная замена, поэтому повторное нажатие его не удваивает
    const r = await kv.compareAndSwap(key, was, next, KEEP);
    if (r.ok) { if (was?.good !== good) await Promise.all([count(q.at, nameOf(good)), was && count(q.at, nameOf(was.good), -1)]); return { state: 'rated', good, lang: q.lang }; }
    was = r.value ?? null;
  }
  throw new Error('оценку меняют одновременно');
}
