// Дневной лимит расхода на модель ответа. Резервируем верхнюю оценку до вызова, после него оставляем фактический расход.
// Счётчик увеличивается атомарно, поэтому одновременные вопросы вместе не превысят лимит.
import { kv } from 'sdk';
import { now, withDeadline } from './clock.js';
import { LLMS, MAX_TOKENS } from './llm_request.js';

export const DAY_LIMIT = 9000; // нейронов из 10 000 бесплатных в сутки UTC, остальное на эмбеддинги и проверки
const UNIT = 100;              // счётчик целый, в сотых долях нейрона
const KEEP = { ttl: 2 * 86400 };
const KEEP_SPENT = { ttl: 30 * 86400 }; // расход без ID авторов показывает tasks/stats

export const QUESTIONS_PER_DAY = 10;
export const questionKey = (user, ms) => `questions:${user}:${new Date(ms).toISOString().slice(0, 10)}`;
/** Один счётчик на оба канала. Сверх лимита тоже считаем попытки, запросы моделей не делаем. */
export async function takeQuestion(user, ms) {
  const count = await kv.incr(questionKey(user, ms), 1, KEEP);
  return Number.isSafeInteger(count) && count > 0 && count <= QUESTIONS_PER_DAY;
}

const limited = () => Object.assign(new Error('дневной лимит исчерпан'), { limited: true, code: 'DAILY_LIMIT' });
/** Cloudflare сообщает, что бесплатный лимит аккаунта кончился раньше нашего: его расходуют и эксперименты.
 *  Статус и текст вместе, по https://developers.cloudflare.com/workers-ai/platform/errors/: 429 бывает и при нехватке мощностей. */
const quota = (e) => e?.status === 429 && /used up your daily free allocation/i.test(e.message);

const TEMPLATE = 100; // токенов на служебную разметку запроса, с запасом
/** Нейронов не больше: каждый токен текста занимает хотя бы один байт, выход ограничен запросом.
 *  Обычно токен длиннее трёх байт, но текст вопроса произвольный, поэтому на это не рассчитываем. */
export function ceiling(model, messages) {
  const [input, output] = LLMS[model].price; const bytes = messages.reduce((s, m) => s + new TextEncoder().encode(m.content).length, 0);
  return ((bytes + TEMPLATE) * input + MAX_TOKENS * output) / 1e6;
}
export const dayKey = (ms) => `spent:${new Date(ms).toISOString().slice(0, 10)}`;
/** Если поправка не записалась, остаётся резерв: лишнего не потратим. Повторять нельзя, она могла примениться дважды.
 *  Ждём недолго: готовый ответ не должен пропасть из-за счётчика. */
const adjust = (key, delta) => withDeadline(kv.incr(key, delta, { create: false }), 500);

/** most: верхняя оценка. call возвращает { neurons }. Расход относим к дню, в который вызов начался.
 *  При любой ошибке расход неизвестен, и резерв остаётся. Исключение одно: бесплатный лимит исчерпан, такой запрос не выполняется и не оплачивается. */
export async function spend(most, call) {
  const hold = Math.ceil(most * UNIT); const key = dayKey(await now()); let used = hold;
  if ((await kv.incr(key, hold, KEEP_SPENT)) > DAY_LIMIT * UNIT) { await adjust(key, -hold); throw limited(); }
  try {
    const r = await call(); if (Number.isFinite(r.neurons)) used = Math.round(r.neurons * UNIT);
    return r;
  } catch (e) { if (!quota(e)) throw e; used = 0; throw limited(); }
  finally { if (used !== hold) await adjust(key, used - hold); }
}
