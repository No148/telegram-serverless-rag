// Дневные счётчики без текстов и ID авторов. Каждый относится к суткам UTC, в которые задали вопрос, в том числе поздняя оценка.
//   asked        принятый вопрос, прошёл личный лимит
//   answer, refusal, empty и причины сбоев из question.js  итог, пишется один раз вместе с ans:<id>
//   personal     упёрлись в личный лимит, в asked не входит
//   good, bad    оценки
// Счётчик может отстать: его сбой не должен портить ответ.
import { kv } from 'sdk';
import { dayKey } from './budget.js';
import { now, withDeadline } from './clock.js';

const DAY = 86400e3; const KEEP_DAYS = 30; const FAILURES = ['limit', 'model', 'queue', 'search', 'interrupted'];
const NAMES = ['asked', 'answer', 'refusal', 'empty', ...FAILURES, 'personal', 'good', 'bad'];
const dateOf = (ms) => new Date(ms).toISOString().slice(0, 10); const keyOf = (ms, name) => `stat:${dateOf(ms)}:${name}`;

/** Ошибку не бросает и дольше 300 мс не ждёт. at: время вопроса. withDeadline сам бросает, если отказал cache, по которому он следит за сроком. */
export async function count(at, name, delta = 1) {
  try { await withDeadline(kv.incr(keyOf(at, name), delta, delta > 0 ? { ttl: KEEP_DAYS * 86400 } : { create: false }), 300); } catch { /* счётчик отстанет */ }
}
/** Под каким именем считать записанный итог. */
export const nameOf = (ans) => (ans.status === 'failed' ? ans.reason : ans.status === 'none' ? 'refusal' : 'answer');

/** Последние days суток, сегодняшние в конце. neurons: расход на модель ответа вместе с ещё не снятыми резервами. */
export async function daily(days) {
  if (!Number.isInteger(days) || days < 1 || days > KEEP_DAYS) throw new Error(`days: целое число от 1 до ${KEEP_DAYS}`);
  const today = await now(); const list = Array.from({ length: days }, (_, i) => today - (days - 1 - i) * DAY);
  return Promise.all(list.map(async (ms) => {
    const [spent, ...values] = await kv.getMany([dayKey(ms), ...NAMES.map((name) => keyOf(ms, name))]); const all = Object.fromEntries(NAMES.map((name, i) => [name, values[i] ?? 0]));
    const failed = Object.fromEntries(FAILURES.filter((name) => all[name]).map((name) => [name, all[name]])); const { asked, answer, refusal, empty, personal, good, bad } = all;
    return { day: dateOf(ms), asked, answer, refusal, empty, failed, personal, good, bad, neurons: (spent ?? 0) / 100 };
  }));
}
