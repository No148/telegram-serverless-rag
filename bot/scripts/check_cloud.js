// Проверочный модуль для scripts/check.mjs. На платформу попадает только на время запуска: лежит вне tgcloud/, поэтому push его не выкладывает.
// Работает с настоящими kv, очередью и чатом владельца. ID пользователя наружу не возвращает.
import { api, kv, tasks } from 'sdk';
import { DAY_LIMIT, QUESTIONS_PER_DAY, dayKey, questionKey, spend, takeQuestion } from '../lib/budget.js';
import { receive, send } from '../lib/chat.js';
import { buildContext } from '../lib/context.js';
import { now } from '../lib/clock.js';
import { deliver } from '../lib/delivery.js';
import { explain } from '../lib/explain.js';
import { buttons } from '../lib/page.js';
import { ask, find, result, solve } from '../lib/question.js';
import { rate } from '../lib/rate.js';
import { found } from '../lib/render.js';
import { activeVersion, chunksFor, lexical } from '../lib/search.js';
import { OWNER_ID } from '../lib/secrets.js';
import { hexText } from '../lib/sha.js';
import { DAY_MS, pause } from '../lib/store.js';
import tap from '../handlers/callback_query.js';
import accessTask from '../tasks/access.js';
import answerTask from '../tasks/answer.js';
import statsTask from '../tasks/stats.js';
import watchTask from '../tasks/watch.js';

const owner = Number(OWNER_ID); const FRESH = { consistent: true }; const TTL = { ttl: 3600 };
const QUESTION = 'Как бот отправляет фото через sendPhoto?';
/** Каждый запуск получает новый изолят, поэтому подмена часов другие запуски не задевает. */
const real = Date.now.bind(Date); const shift = (iso) => { const off = Date.parse(iso) - real(); Date.now = () => real() + off; };
const testDay = (day) => { if (!/^2001-/.test(day)) throw new Error('только тестовые сутки 2001 года'); return day; };
const counter = async (key) => (await kv.get(key, FRESH)) ?? 0;
const accessKey = (tag) => { if (!/^[0-9a-f]{12}$/.test(tag)) throw new Error('неверная метка проверки'); return `check:access:${tag}`; };
/** Выполняет go с отдельной записью режима. Рабочую запись access не меняем: иначе проверка открыла бы бота всем или закрыла его гостям.
 *  Подмена не удалась или код пишет режим под другим именем: ошибка до записи. */
async function apart(tag, go) {
  const name = accessKey(tag); const { get, compareAndSwap } = kv;
  const mine = {
    get: (key, ...rest) => get.call(kv, key === 'access' ? name : key, ...rest),
    compareAndSwap: (key, was, next) => { if (key !== 'access') throw new Error('режим доступа хранится под другим именем'); return compareAndSwap.call(kv, name, was, next, TTL); },
  };
  Object.assign(kv, mine); if (kv.get !== mine.get || kv.compareAndSwap !== mine.compareAndSwap) throw new Error('kv не подменяется, режим доступа не проверен');
  try { return await go(name); } finally { Object.assign(kv, { get, compareAndSwap }); }
}

async function makeQuestion({ channel, user = owner }) {
  const version = await activeVersion(); const list = await lexical(version, QUESTION);
  const sources = buildContext(list, await chunksFor(version.ver, list)).map(({ n, section, title, url, whole, chunks }) => ({ n, section, title, url, whole, chunks }));
  const at = Date.now(); return { user, channel, ...(channel === 'chat' && { chatId: owner }), question: QUESTION, lang: 'ru', ver: version.ver, at, expires: at + DAY_MS, method: 'bm25', list, sources };
}

const steps = {
  /** Вопрос, задача ответа которого «оборвалась»: её не ставим совсем. text: итог записан, но не доставлен. day: задан в тестовые сутки, туда же попадут его счётчики. */
  async seed({ id, channel, watch = [], text, stranger, expired, day }) {
    if (day) shift(`${testDay(day)}T12:00:00Z`);
    const q = await makeQuestion({ channel, user: stranger ? owner + 1 : owner }); if (expired) q.expires = q.at - 1000;
    await kv.set(`q:${id}`, q, TTL); await kv.set(`own:${id}`, q.user, TTL);
    if (text) await kv.set(`ans:${id}`, { status: 'answer', text, cited: [1] }, TTL);
    if (channel === 'chat') { const m = await send(owner, found('ru', q.sources, { semantic: true, queued: true })); await kv.set(`msg:${id}`, m.message_id, TTL); }
    for (const after of watch) await tasks.enqueue('watch', { id, after }, { delay: after });
    return { sources: q.sources.length };
  },
  async state({ id }) {
    const [q, ans, msg, delivery, watch, answer, first] = await kv.getMany([`q:${id}`, `ans:${id}`, `msg:${id}`, `delivery:${id}`, `log:${id}:watch`, `log:${id}:answer`, `log:${id}:first`], FRESH);
    return { exists: Boolean(q), ans, msg, delivery, watch, answer, first };
  },
  /** Правка тем же текстом: way same значит, что в чате сейчас ровно записанный итог. */
  async shown({ id }) { const [q, ans] = await kv.getMany([`q:${id}`, `ans:${id}`], FRESH); return { way: (await deliver(id, q, ans, { own: true })).way }; },
  /** Обработчик задачи напрямую, без очереди. Когда делать нечего, он не оставляет следов, поэтому из очереди его запуск не отличить от потери задачи.
   *  Здесь done значит, что он отработал до конца. Если бы он дошёл до модели, появилась бы запись log:<id>:answer. */
  async late({ id }) { await answerTask({ id }); return { done: true }; },
  async lateWatch({ id, after }) { await watchTask({ id, after }); return { done: true }; },

  /** started: этот вызов поставил задачу ответа. Одна задача вызывает модель не больше одного раза. */
  async ask({ key, text = QUESTION }) { const about = {}; const r = await ask({ user: owner, channel: 'app', key, text }, about); return { ...r, started: Boolean(about.started) }; },
  find: ({ key }) => find({ user: owner, channel: 'app', key }),
  result: ({ id, stranger }) => result({ user: stranger ? owner + 1 : owner, id }),
  /** Разбор и время внутри функции. Тексты разделов наружу не возвращаем. */
  async why({ id, stranger }) {
    const start = await now(); const r = await explain({ user: stranger ? owner + 1 : owner, id }); const ms = (await now()) - start; if (r.state !== 'ready') return { r, ms };
    return { ms, r: { state: r.state, method: r.method, answer: r.answer, lists: r.lists, times: r.times, sent: r.sections.filter((s) => s.n).map((s) => s.url), filled: r.sections.every((s) => s.title && s.text) } };
  },
  /** Показать или изменить тестовый режим. guest: add или remove, гость это посторонний из enter. broken: испорченная запись, в которой указан public. */
  access: ({ tag, mode, guest, broken }) => apart(tag, async (name) => {
    if (broken) { await kv.set(name, { mode: 'public' }, TTL); return accessTask(); }
    return accessTask(mode || guest ? { ...(mode && { mode }), ...(guest && { [guest]: owner + 1 }) } : undefined);
  }),
  /** Кого пускает тестовый режим. Текст пустой, поэтому впущенный получает invalid: ни поиска, ни модели, ни расхода квоты. */
  enter: ({ tag }) => apart(tag, async () => {
    const [own, stranger, other] = await Promise.all([0, 1, 2].map(async (n) => (await ask({ user: owner + n, channel: 'app', key: 'check', text: '' })).state !== 'closed')); return { own, stranger, other };
  }),
  /** Принятый вопрос постороннего при закрытом доступе. */
  reread: ({ tag, id }) => apart(tag, async () => { const user = owner + 1; return { result: (await result({ user, id })).state, why: (await explain({ user, id })).state }; }),

  async rate({ id, good, stranger, day }) { if (day) shift(`${testDay(day)}T12:00:00Z`); const r = await rate({ user: stranger ? owner + 1 : owner, id, good }); return { state: r.state, good: r.good }; },
  /** Нажатие в чате: обработчик напрямую, правка сообщения настоящая. Номера нажатия у Telegram нет, поэтому на answerCallbackQuery придёт ошибка, обработчик её пропускает. */
  async tap({ id, good, update, day }) {
    const message = { message_id: await kv.get(`msg:${id}`, FRESH), chat: { id: owner } }; shift(`${testDay(day)}T12:00:00Z`);
    await tap({ id: 'check', from: { id: owner, language_code: 'ru' }, data: `r:${id}:${Number(good)}`, message }, { update: { update_id: update } }); return {};
  },
  /** Правка теми же кнопками: same значит, что в чате сейчас ровно они. */
  async marked({ id, good }) {
    try { await api.editMessageReplyMarkup({ chat_id: owner, message_id: await kv.get(`msg:${id}`, FRESH), ...buttons(id, 'ru', { rate: true, good }) }); return { way: 'edit' }; }
    catch (e) { if (/message is not modified/i.test(`${e?.description ?? ''} ${e?.message ?? ''}`)) return { way: 'same' }; throw e; }
  },
  /** То, что показывает tasks/stats за одни сутки. Без day сегодняшние, только чтение. */
  async stats({ day }) { if (day) shift(`${testDay(day)}T12:00:00Z`); return (await statsTask({ days: 1 }))[0]; },
  async chat({ key }) { await receive({ update: key, user: owner, chatId: owner, text: QUESTION }); return {}; },
  /** ID вычисляем так же, как сервис, ещё до отправки: иначе после обрыва уборка не нашла бы запись. */
  async idOf({ channel, key }) { return { id: (await hexText(`${channel}:${owner}:${key}`)).slice(0, 32) }; },

  /** Одновременные резервы. Расход равен резерву, поэтому пройти должно ровно столько, сколько помещается в лимит. */
  async rush({ day, n, most }) {
    shift(`${testDay(day)}T12:00:00Z`);
    const all = await Promise.allSettled(Array.from({ length: n }, () => spend(most, async () => { await pause(500); return { neurons: most }; })));
    return { passed: all.filter((r) => r.status === 'fulfilled').length, limited: all.filter((r) => r.reason?.limited).length };
  },
  // Только синтетические сутки. Рабочий счётчик владельца не трогаем.
  async personal({ day, next }) {
    const at = Date.parse(`${testDay(day)}T12:00:00Z`); const tomorrow = Date.parse(`${testDay(next)}T12:00:00Z`);
    const key = questionKey(owner, at);
    await kv.set(key, QUESTIONS_PER_DAY - 1, TTL);
    const pair = await Promise.all([takeQuestion(owner, at), takeQuestion(owner, at)]);
    return { allowed: pair.filter(Boolean).length, blocked: !(await takeQuestion(owner, at)), reset: await takeQuestion(owner, tomorrow) };
  },
  async counter({ day }) { return { units: await counter(`spent:${testDay(day)}`) }; },
  /** Резерв, фактический расход, неизвестный расход, исчерпанный лимит Cloudflare. */
  async settle({ day }) {
    shift(`${testDay(day)}T12:00:00Z`); const key = dayKey(Date.now()); const out = {};
    await spend(300, async () => { out.held = await counter(key); return { neurons: 15.5 }; }); out.known = await counter(key);
    await spend(300, async () => { throw new Error('обрыв'); }).catch((e) => { out.lostLimited = Boolean(e.limited); }); out.lost = await counter(key);
    await spend(300, async () => { throw Object.assign(new Error('you have used up your daily free allocation'), { status: 429 }); }).catch((e) => { out.quotaLimited = Boolean(e.limited); }); out.quota = await counter(key);
    return out;
  },
  /** Вызов начался до полуночи UTC и закончился после. Первые сутки заполнены, новые открыты. */
  async midnight({ day, next }) {
    const a = `spent:${testDay(day)}`; const b = `spent:${testDay(next)}`; const out = {};
    shift(`${day}T23:59:58Z`); await spend(DAY_LIMIT, async () => { shift(`${next}T00:00:01Z`); return { neurons: DAY_LIMIT }; }); out.first = await counter(a); out.second = await counter(b);
    shift(`${day}T23:59:58Z`); out.closed = await spend(1, async () => ({ neurons: 1 })).then(() => false, (e) => Boolean(e.limited));
    shift(`${next}T00:00:01Z`); out.open = await spend(1, async () => ({ neurons: 1 })).then(() => true, () => false); out.after = [await counter(a), await counter(b)];
    return out;
  },
  /** Весь путь при исчерпанном лимите: solve доходит до резерва и получает отказ, модель не вызывается. */
  async limit({ id, day }) {
    shift(`${testDay(day)}T12:00:00Z`); const key = dayKey(Date.now()); await kv.set(key, DAY_LIMIT * 100, TTL);
    await kv.set(`q:${id}`, await makeQuestion({ channel: 'app' }), TTL); const r = await solve(id); const seen = await result({ user: owner, id });
    return { ans: r.ans, neurons: r.log.neurons ?? null, state: seen.state, reason: seen.reason, sources: seen.sources?.length, units: await counter(key) };
  },
  async clean({ ids, days, tag }) {
    const stats = []; let cursor; do { const page = await kv.entries({ prefix: 'stat:2001-', ...(cursor && { cursor }) }); stats.push(...page.entries.map(([key]) => key)); cursor = page.cursor; } while (cursor);
    const keys = [accessKey(tag), ...stats, ...ids.flatMap((id) => [`q:${id}`, `own:${id}`, `ans:${id}`, `msg:${id}`, `delivery:${id}`, `log:${id}:first`, `log:${id}:answer`, `log:${id}:watch`, `rate:${id}`]), ...days.flatMap((d) => [`spent:${testDay(d)}`, questionKey(owner, Date.parse(`${testDay(d)}T12:00:00Z`))])];
    let gone = 0; for (let i = 0; i < keys.length; i += 20) gone += (await Promise.all(keys.slice(i, i + 20).map((k) => kv.delete(k)))).filter(Boolean).length;
    return { gone };
  },
  async hello({ text }) { await api.sendMessage({ chat_id: owner, text }); return {}; },
};
export default async function ({ step, ...args }) { if (!Object.hasOwn(steps, step)) throw new Error('неизвестный шаг'); return steps[step](args); }
