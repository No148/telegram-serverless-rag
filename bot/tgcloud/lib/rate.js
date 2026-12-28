// Оценка ответа: «полезно» или «не помогло». Общая для чата и Mini App.
//   rate:<id>  { good, lang, channel, state }  30 дней с последней оценки. Вопроса, ответа и ID автора в записи нет
import { kv } from 'sdk';
import { ID, open, view } from './question.js';
import { count } from './stats.js';
import { owner } from './store.js';

const KEEP = { ttl: 30 * 86400 }; const is = (state) => ({ state }); const nameOf = (good) => (good ? 'good' : 'bad');
/** Оценивать есть что только у ответа и отказа. У сбоя и пустой выдачи кнопок нет. */
export const rateable = (id, q, ans) => ['answer', 'refusal'].includes(view(id, q, ans).state);

/** good: true или false. Ставит и меняет только автор, пока вопрос хранится, режим доступа не важен.
 *  Состояния: rated, invalid (не ID или не оценка), expired (свой вопрос, срок вышел), unknown (чужой, не существует или оценивать нечего). */
export async function rate({ user, id, good }) {
  if (typeof id !== 'string' || !ID.test(id) || typeof good !== 'boolean') return is('invalid');
  // Кнопку могли нажать сразу после ответа, когда обычное чтение его ещё не видит
  let found = await open(id, user); if (!found?.ans) found = await open(id, user, true);
  if (!found) return is(user && (await owner(id)) === user ? 'expired' : 'unknown');
  const { q, ans } = found; if (!rateable(id, q, ans)) return is('unknown');

  const key = `rate:${id}`; const next = { good, lang: q.lang, channel: q.channel, state: view(id, q, ans).state }; let was = await kv.get(key);
  for (let left = 5; left; left--) {
    // Пишем и ту же оценку: обычное чтение могло отстать. Счётчик меняет только удачная замена, поэтому повторное нажатие его не удваивает
    const r = await kv.compareAndSwap(key, was, next, KEEP);
    if (r.ok) { if (was?.good !== good) await Promise.all([count(q.at, nameOf(good)), was && count(q.at, nameOf(was.good), -1)]); return { state: 'rated', good, lang: q.lang }; }
    was = r.value ?? null;
  }
  throw new Error('оценку меняют одновременно');
}
