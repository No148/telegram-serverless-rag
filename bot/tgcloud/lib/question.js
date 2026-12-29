// Общий сервис вопросов для чата и Mini App. О сообщениях чата здесь ничего нет, их отправляют chat.js и delivery.js.
// ask ищет разделы и ставит задачи, у него около 3 с. solve работает в фоновой задаче, у неё около 30 с: получает ответ модели.
// result и find читают результат, поиск и модель они не запускают.
import { tasks } from 'sdk';
import { allowed } from './access.js';
import { now, withDeadline } from './clock.js';
import { embedQuestion, generate } from './cloudflare.js';
import { SECTIONS, buildContext } from './context.js';
import { replyLanguage } from './llm_request.js';
import { parseReply, unknownNames } from './reply.js';
import { takeQuestion } from './budget.js';
import { DEPTH, fuseSections } from './rrf.js';
import { activeVersion, chunksFor, dense, lexical } from './search.js';
import { hexText } from './sha.js';
import { count } from './stats.js';
import { DAY_MS, brief, decide, decision, own, peek, question, reserve, retry, save } from './store.js';

export const LIMIT = 1000;        // знаков в вопросе
const EMBED_MS = 1500;            // срок проверен на итерации 0
const QUEUE_BY_MS = 1900;         // к этому времени от начала обработки пора отдавать разделы
const SETTLE_BY_MS = 2500;        // к этому времени обработчику пора закончить с записями, его обрывают около 3 с
const MODEL_MS = 20000;           // самый долгий вызов gemma на итерации 4 занял 9,1 с
export const RECORD_MS = 25000;   // дольше записать итог не пытаемся: запуск оборвут около 30-й секунды, а его ещё нужно доставить
// Секунд от вопроса до проверок сторожем. К первой задача answer уже завершена или оборвана. Обе ставим сразу:
// задачу платформа не повторяет, и потеря одной не должна отменять другую. Больше нельзя: с повторами вышло бы свыше 10 постановок
const WATCH = [45, 300];
const SEARCH_LOST_MS = 10000;     // запуск с поиском к этому времени уже завершён или оборван
const ANSWER_LOST_MS = 600000;    // и задача, и обе проверки сторожа уже должны были закончиться

const CHANNELS = ['chat', 'app']; const KEY = /^[\w-]{1,64}$/; export const ID = /^[0-9a-f]{32}$/;
/** Причины: limit (дневной лимит), model (модель не ответила), queue (задача не поставлена), search (поиск сломался), interrupted (обрыв). */
export const failed = (reason) => ({ status: 'failed', reason });
const UNKNOWN = { state: 'unknown' }; const CLOSED = { state: 'closed' };

/** Одна отправка всегда даёт один ID, поэтому его можно восстановить по ключу. Каналы и авторы не пересекаются. */
const idOf = async ({ user, channel, key }) => (await hexText(`${channel}:${user}:${key}`)).slice(0, 32);
const validKey = ({ channel, key }) => CHANNELS.includes(channel) && typeof key === 'string' && KEY.test(key);

/** Что видит клиент. Состояния: waiting, answer, refusal (в разделах нет ответа), empty (ничего не найдено), failed.
 *  Номера [n] в тексте и в cited указывают на sources. Пустой cited у answer: модель не назвала источник.
 *  unknown: имена из ответа, которых не было в тексте для модели. Если таких нет, нет и поля. */
export function view(id, q, ans) {
  const sources = (q.sources ?? []).map(({ n, title, url }) => ({ n, title, url }));
  const is = (state, more) => ({ id, state, ...more, question: q.question, lang: q.lang, method: q.method ?? null, ver: q.ver, at: q.at, expires: q.expires, sources });
  if (ans?.status === 'failed') return is('failed', { reason: ans.reason });
  if (q.sources && !sources.length) return is('empty');
  if (ans && q.sources) return is(ans.status === 'none' ? 'refusal' : 'answer', { text: ans.text, cited: ans.cited, ...(ans.unknown && { unknown: ans.unknown }) });
  return is('waiting');
}
const overdue = (q, time) => time > q.at + (q.sources ? ANSWER_LOST_MS : SEARCH_LOST_MS);
/** Запись вопроса и итог. null: чужой, истёкший, несуществующий или ещё не видимый вопрос.
 *  Срок ожидания вышел: записываем это как итог, поэтому поздняя задача его уже не изменит и модель не вызовет.
 *  Перед записью перечитываем последнее значение, обычное чтение могло отстать. Не записалось: ждём дальше, решит следующее чтение. */
export async function open(id, user, latest = false) {
  const [q, ans] = await peek(id, latest); const time = await now(); if (!q || q.user !== user || time >= q.expires) return null;
  if (view(id, q, ans).state !== 'waiting' || !overdue(q, time)) return { q, ans };
  if (!latest) return open(id, user, true);
  const w = await decide(id, q, failed('interrupted'), time).catch(() => null); return { q, ans: w?.ans };
}
async function look(id, user, latest) { const r = await open(id, user, latest); return r ? view(id, r.q, r.ans) : UNKNOWN; }
/** Получить результат. unknown: чужой, истёкший, несуществующий или ещё не видимый вопрос, различить их снаружи нельзя.
 *  Режим доступа здесь не важен: автор дочитывает принятый вопрос. Без верного ID отвечаем, открыт ли доступ. */
export async function result({ user, id }) {
  if (typeof id === 'string' && ID.test(id)) return look(id, user);
  return (await allowed(user, false)) ? UNKNOWN : CLOSED;
}
/** То же по ключу отправки: клиент мог не дождаться ответа с ID. Вопроса не создаёт. */
export async function find({ user, channel, key }) {
  return validKey({ channel, key }) ? look(await idOf({ user, channel, key }), user) : UNKNOWN;
}

/** Платформа иногда отклоняет постановку, на итерации 0 так было 25 раз из 270. */
const enqueue = (...task) => retry(() => tasks.enqueue(...task));
/** Записывает найденное и ставит все задачи. Ошибка: хотя бы одна не поставлена. */
async function queue(id, q, about) {
  await save(id, q); own(id, q); // own не ждём: от этой записи зависит только текст об истёкшем разборе
  const jobs = [enqueue('answer', { id }).then(() => { about.started = true; }), ...WATCH.map((delay) => enqueue('watch', { id, after: delay }, { delay }))];
  const bad = (await Promise.allSettled(jobs)).find((r) => r.status === 'rejected'); if (bad) throw bad.reason;
  return true;
}
async function search(version, text, log) {
  const start = await now(); const e = await withDeadline(embedQuestion(text), EMBED_MS); const semantic = Boolean(e.value);
  log.embed = (await now()) - start; if (!semantic) log.embedError = e.timeout ? 'тайм-аут' : brief(e.error);
  // Сохраняем исходные места для разбора и итоговую пятёрку для модели.
  const [words, meaning] = await Promise.all([lexical(version, text, DEPTH), semantic ? dense(version, e.value, DEPTH) : null]);
  const list = meaning ? fuseSections(words, meaning).slice(0, SECTIONS).map((x) => [x.section, x.score, x.chunk]) : words;
  const sources = list.length ? buildContext(list, await chunksFor(version.ver, list.slice(0, SECTIONS))).map(({ n, section, title, url, whole, chunks }) => ({ n, section, title, url, whole, chunks })) : [];
  log.search = (await now()) - start - log.embed; return { method: semantic ? 'rrf' : 'bm25', ...(semantic && { words, meaning }), list, sources, took: { embed: log.embed, search: log.search } };
}

/** Задать вопрос. user: автор, подтверждённый Telegram. ui: язык интерфейса, ru или en, нужен только вопросу из одного идентификатора. key: ключ отправки, повтор с ним возвращает прежний вопрос (repeated) и ничего не запускает.
 *  Кроме состояний из view бывают closed, invalid (reason: empty, long, key) и conflict: этот ключ уже занят другим текстом.
 *  about: подробности для канала, клиенту их не отдаём. started: задача ответа точно поставлена, promised: поставлены и обе проверки, log: время этапов.
 *  admitted: доступ только что проверил сам канал, endpoint это поле не передаёт.
 *  settle: чат вызывает её после отправки разделов, чтобы запись о сбое постановки не задержала сообщение. */
export async function ask({ user, channel, key, text, ui, chatId, admitted = false }, about = {}) {
  const at = await now(); if (!admitted && !(await allowed(user))) return CLOSED;
  const asked = typeof text === 'string' ? text.trim() : '';
  const reason = !asked ? 'empty' : [...asked].length > LIMIT ? 'long' : !validKey({ channel, key }) ? 'key' : null; if (reason) return { state: 'invalid', reason };
  const spare = () => Math.min(500, Math.max(100, at + SETTLE_BY_MS - Date.now())); const log = about.log = { at, channel }; const id = await idOf({ user, channel, key });
  const version = await activeVersion(); if (!version) throw new Error('корпус не загружен');
  const q = { user, channel, ...(channel === 'chat' && { chatId }), question: asked, lang: replyLanguage(asked, ui), ver: version.ver, at, expires: at + DAY_MS };
  about.q = q; const fail = async (reason) => (await withDeadline(decide(id, q, failed(reason), Date.now() + spare(), 50), spare())).value?.ans;
  if (!(await reserve(id, q))) {
    const old = await retry(() => question(id)); if (old && old.question !== asked) return { state: 'conflict' };
    return { ...(await look(id, user, true)), repeated: true };
  }
  try {
    // Только победитель reserve тратит квоту. Не повторяем incr при сбое связи.
    if (!(await takeQuestion(user, at))) {
      const ans = failed('personal'); await decide(id, q, ans, Date.now() + spare(), 50);
      return view(id, q, ans);
    }
    count(at, 'asked'); // не ждём: поиск дольше
    Object.assign(q, await search(version, asked, log));
  }
  catch (e) { await fail('search'); throw e; }
  if (!q.sources.length) { await Promise.all([withDeadline(save(id, q), spare()), count(at, 'empty')]); return view(id, q); }

  const before = await now(); const queued = queue(id, q, about); const r = await withDeadline(queued, Math.max(200, at + QUEUE_BY_MS - before));
  about.promised = Boolean(r.value); if (!r.value) log.queueError = r.timeout ? 'тайм-аут' : brief(r.error);
  log.queue = (await now()) - before;
  // Если задача так и не поставлена, записываем это: иначе приложение ждало бы ответ зря. При тайм-ауте сначала даём постановке закончиться
  about.settle = async () => {
    const end = r.timeout && !about.started ? await withDeadline(queued, Math.max(0, at + SETTLE_BY_MS - Date.now())) : r;
    if (about.started) return null;
    return (await fail('queue')) ?? (end.error ? failed('queue') : null); // не записалось и неизвестно, поставлена ли задача: ждём
  };
  const lost = channel === 'chat' ? (r.error && !about.started ? failed('queue') : null) : await about.settle();
  return view(id, q, lost);
}

/** Ответ модели. Возвращает вопрос и действующий итог. null: делать нечего. Без ans итог записать не удалось, показывать его нельзя. */
export async function solve(id) {
  const start = await now(); const q = await question(id); if (!q?.sources?.length) return null;
  if (await decision(id).catch(() => null)) return null; // задача опоздала, итог уже есть: модель не вызываем
  const log = { at: q.at, channel: q.channel, wait: start - q.at };
  const work = async () => {
    const context = buildContext(q.list, await chunksFor(q.ver, q.list.slice(0, SECTIONS))); const r = await generate(q.question, context, q.lang);
    Object.assign(log, { neurons: r.neurons, output: r.output, finish: r.finish });
    const reply = parseReply(r.text, q.sources.length);
    if (r.finish !== 'stop' || !reply.text) throw Object.assign(new Error('ответ пустой или оборван'), { code: 'EMPTY_REPLY' });
    const unknown = unknownNames(reply.text, [q.question, ...context.map((s) => s.text)]);
    return { status: reply.status, text: reply.text, cited: reply.cited, dropped: reply.dropped, ...(unknown.length && { unknown }) };
  };
  const g = await withDeadline(work(), MODEL_MS); log.model = (await now()) - start;
  if (g.value) Object.assign(log, { status: g.value.status, cited: g.value.cited, dropped: g.value.dropped, unknown: g.value.unknown?.length ?? 0 }); else log.error = g.timeout ? 'тайм-аут' : brief(g.error);
  const mine = g.value ? { status: g.value.status, text: g.value.text, cited: g.value.cited, ...(g.value.unknown && { unknown: g.value.unknown }) } : failed(g.error?.limited ? 'limit' : 'model');
  try { const { ans, own } = await decide(id, q, mine, start + RECORD_MS); return { q, ans, own, log }; }
  catch (e) { log.recordError = brief(e); return { q, ans: null, own: false, log }; }
}
