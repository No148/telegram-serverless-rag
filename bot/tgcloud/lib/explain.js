// Разбор поиска для автора вопроса: три выдачи, фрагменты, расчёт RRF и время этапов. Модели не вызывает.
// Список, по которому бот отвечал, берём из записи. Для прежнего dense восстанавливаем BM25 по версии корпуса.
import { kv } from 'sdk';
import { allowed } from './access.js';
import { now } from './clock.js';
import { SECTIONS, sectionUrl } from './context.js';
import { ID, open, view } from './question.js';
import { DEPTH, K, fuseSections } from './rrf.js';
import { lexical, textsOf, versionOf } from './search.js';
import { owner } from './store.js';

const is = (state) => ({ state });
/** [[раздел, балл, фрагмент], …] в { раздел: { place, score, chunk } }. */
const places = (list) => new Map(list.map(([section, score, chunk], i) => [section, { place: i + 1, score, chunk }]));

/** Состояния: ready, closed (нет доступа), invalid (не ID), expired (свой вопрос, срок вышел), unknown (чужой или не существует, различить нельзя).
 *  lists: номера в sections для каждого способа, по пять. null: нет вектора вопроса, поэтому способ посчитать нельзя.
 *  У раздела n это номер источника в ответе, null: модели его не отбирали. text: у отобранных ровно то, что идёт модели, у остальных лучший фрагмент.
 *  dense, bm25 и rrf: место и балл в первых двадцати, у rrf в объединённом списке. */
export async function explain({ user, id }) {
  if (!allowed(user)) return is('closed');
  if (typeof id !== 'string' || !ID.test(id)) return is('invalid');
  // Вопрос записывается дважды: при приёме и после поиска. Обычное чтение могло не увидеть ни одной записи или только первую, без разделов
  let found = await open(id, user); if (!found?.q.sources) found = await open(id, user, true);
  if (!found) return is((await owner(id)) === user ? 'expired' : 'unknown');
  const { q, ans } = found; if (!q.sources?.length) return is('unknown'); // ничего не найдено или поиск не закончен: кнопки у таких вопросов нет
  // Вопросы до появления разбора хранят только пять разделов. Убрать условие, когда новая версия проработает сутки
  const version = await versionOf(q.ver); if (!version || (q.method === 'dense' && q.list.length <= SECTIONS)) return is('expired');

  const start = await now(); const legacy = q.method === 'dense';
  const dense = legacy ? q.list : q.meaning;
  const bm25 = legacy ? await lexical(version, q.question, DEPTH) : q.words ?? q.list; const middle = await now();
  const fused = dense ? fuseSections(bm25, dense) : null; const end = await now();
  const ranks = { dense: dense ? places(dense) : null, bm25: places(bm25), rrf: fused && places(fused.map((x) => [x.section, x.score, x.chunk])) };

  const top = Object.fromEntries(Object.entries(ranks).map(([name, all]) => [name, all && [...all.keys()].slice(0, SECTIONS)]));
  const names = [...new Set([...q.sources.map((s) => s.section), ...Object.values(top).flatMap((x) => x ?? [])])];
  const sent = new Map(q.sources.map((s) => [s.section, s])); const chunksOf = (s) => sent.get(s)?.chunks ?? [ranks.rrf.get(s).chunk];
  const [texts, [first, answer]] = await Promise.all([textsOf(version.ver, names.flatMap(chunksOf)), kv.getMany([`log:${id}:first`, `log:${id}:answer`]).catch(() => [])]);
  const hit = (name, section) => { const x = ranks[name]?.get(section); return x ? { place: x.place, score: x.score, chunk: x.chunk } : null; };
  const sections = names.map((section) => {
    const chunks = chunksOf(section); const body = chunks.map((num) => texts.get(num)); const title = body[0].split('\n', 1)[0].split(' > ').at(-1);
    return { section, n: sent.get(section)?.n ?? null, title, url: sectionUrl(section), whole: sent.get(section)?.whole ?? false, chunks, text: body.join('\n'), dense: hit('dense', section), bm25: hit('bm25', section), rrf: hit('rrf', section) };
  });

  const { state, reason = null, cited = [], question, lang, method, ver, at, expires } = view(id, q, ans);
  return {
    id, state: 'ready', question, lang, method, ver, at, expires, answer: { state, reason, cited }, k: K, depth: DEPTH,
    lists: Object.fromEntries(Object.entries(top).map(([name, all]) => [name, all && all.map((s) => names.indexOf(s))])), sections,
    // Время в мс. null: этапа не было или он ещё не записан в журнал. Время сравнения отдельно показываем только для прежнего dense.
    times: { embed: q.took?.embed ?? null, search: q.took?.search ?? null, first: first?.total ?? null, model: reason === 'limit' ? null : answer?.model ?? null, total: answer?.total ?? null, bm25: legacy ? middle - start : null, rrf: legacy ? end - middle : null },
  };
}
