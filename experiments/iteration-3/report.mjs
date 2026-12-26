// Таблицы из трёх сохранённых списков и разметки. Сначала проверяет предсказания, записанные до прогона.
//   node report.mjs --dev <файл разметки> [--lists <папка>] [--runs <папка>]
import fs from 'node:fs';
import path from 'node:path';
import { DEPTH, fuseSections } from '../iteration-0/tgcloud/lib/rrf.js';
import { args, guard, isMain, loadQuestions } from '../iteration-2/data.mjs';
import { evidence, placesOf, summarize } from '../iteration-2/metrics.mjs';
import { parseRun } from '../iteration-2/report.mjs';
import { HERE, loadLists } from './fuse.mjs';

const num = (x, digits = 3) => x.toFixed(digits).replace('.', ',');
const table = (head, rows) => [head, head.map((_, i) => (i ? '---:' : '---')), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
const TITLES = { bm25: 'BM25', bge: 'Dense, bge-m3', rrf: 'Гибрид, RRF' };

/** Известно до прогона из формулы и таблиц итерации 2. */
export const EXPECTED = { maxHit5: 16, gains: ['dev-002'], misses: ['dev-001', 'dev-009'], sameAsDense: ['dev-007', 'dev-008', 'dev-009', 'dev-017'] };

export const outcome = (base, now) => (!base && now ? 'выигрыш' : base && !now ? 'проигрыш' : 'без изменения');
/** Гибрид становится кандидатом, только если нашёл больше, чем dense. */
export const candidate = (sums) => (sums.rrf.hit5 > sums.bge.hit5 ? 'rrf' : 'bge');
export const totals = (set, runs) => Object.fromEntries(Object.keys(TITLES).map((m) => [m, summarize(set.questions, runs[m].rows)]));

/** Список нарушений. Любое означает ошибку в коде или в рассуждении. */
export function violations(set, runs, expected = EXPECTED) {
  const out = []; const sums = totals(set, runs);
  set.questions.forEach((q, i) => {
    const { list } = runs.rrf.rows[i]; const bm25 = runs.bm25.rows[i].top; const dense = runs.bge.rows[i].top.slice(0, DEPTH).map((x) => x[0]);
    const both = list.map((x) => Boolean(x.bm25 && x.dense));
    if (both.lastIndexOf(true) >= 0 && both.slice(0, both.lastIndexOf(true)).includes(false)) out.push(`${q.id}: раздел из одного списка стоит выше раздела из обоих`);
    list.forEach((x, k) => { if (!both[k] && k + 1 < (x.bm25 ?? x.dense).place) out.push(`${q.id}: ${x.section} поднялся выше своего места в единственном списке`); });
    const same = JSON.stringify(list.map((x) => x.section)) === JSON.stringify(dense);
    if ((!bm25.length || expected.sameAsDense.includes(q.id)) && !same) out.push(`${q.id}: порядок отличается от dense`);
  });
  sums.rrf.scored.forEach((r, i) => {
    if (r.hit5 && !sums.bge.scored[i].hit5 && !expected.gains.includes(r.id)) out.push(`${r.id}: неожиданный выигрыш у dense`);
    if (r.hit5 && expected.misses.includes(r.id)) out.push(`${r.id}: попал в пятёрку`);
  });
  if (sums.rrf.hit5 > expected.maxHit5) out.push(`Hit@5 ${sums.rrf.hit5} больше предела ${expected.maxHit5}`);
  return out;
}
/** Hit@5 при обратном порядке равных баллов: формула симметрична, поэтому достаточно поменять списки местами. */
export function reversedTies(set, runs) {
  const rows = set.questions.map((q, i) => ({ id: q.id, places: placesOf(fuseSections(runs.bge.rows[i].top, runs.bm25.rows[i].top).map((x, k) => ({ section: x.section, place: k + 1 })), evidence(q)) }));
  return summarize(set.questions, rows);
}
export function report(set, runs) {
  const names = Object.keys(TITLES); const sums = totals(set, runs); const out = []; const first = sums.bm25; const lang = (s, l) => s.lang[l]?.hit5 ?? '–';
  out.push(`## Набор ${set.name}`, table(['Метод', `Hit@5, из ${first.n}`, 'MRR@10', `Hit@20, из ${first.n}`, `Все факты @5, из ${first.n}`, `RU, из ${first.lang.ru?.n ?? 0}`, `EN, из ${first.lang.en?.n ?? 0}`],
    names.map((m) => { const s = sums[m]; return [TITLES[m], s.hit5, num(s.mrr10), s.hit20, s.all5, lang(s, 'ru'), lang(s, 'en')]; })));

  const place = (r) => r.place ?? 'нет';
  const shift = (from, to) => (from === to ? '0' : from === null ? 'появился' : to === null ? 'выпал' : `${from > to ? '+' : '−'}${Math.abs(from - to)}`);
  out.push('### Исход по вопросам', table(['Вопрос', 'Язык', 'BM25', 'Dense', 'Гибрид', 'Относительно BM25', 'Относительно dense', 'Сдвиг к dense'], sums.rrf.scored.map((r, i) => {
    const [b, d] = [sums.bm25.scored[i], sums.bge.scored[i]];
    return [r.id, r.lang, place(b), place(d), place(r), outcome(b.hit5, r.hit5), outcome(d.hit5, r.hit5), shift(d.place, r.place)];
  })));
  const counts = (m) => ['выигрыш', 'проигрыш', 'без изменения'].map((o) => sums.rrf.scored.filter((r, i) => outcome(sums[m].scored[i].hit5, r.hit5) === o).length);
  out.push(table(['Гибрид относительно', 'Выигрыш', 'Проигрыш', 'Без изменения'], [['BM25', ...counts('bm25')], ['Dense', ...counts('bge')]]));

  // Кто стоит выше нужного раздела там, где место изменилось
  const byId = new Map(runs.rrf.rows.map((r) => [r.id, r])); const at = (hit) => hit?.place ?? 'нет';
  const moved = sums.rrf.scored.filter((r, i) => r.place !== sums.bge.scored[i].place);
  out.push('### Что стоит до нужного раздела, если место отличается от dense', table(['Вопрос', 'Место', 'Раздел', 'BM25', 'Dense', 'Балл'], moved.flatMap((r) =>
    byId.get(r.id).list.slice(0, Math.min(r.place ?? 5, 10)).map((x, k) => [r.id, k + 1, x.section, at(x.bm25), at(x.dense), num(x.score, 5)]))));

  // Hit@5 не видит вопросов, где в пятёрке остался один факт из двух
  const all = (m, i) => (sums[m].scored[i].all5 ? 'да' : 'нет'); const best = (m, id, f) => Math.min(...f.evidence.map((e) => runs[m].rows.find((r) => r.id === id).places[e.section_id] ?? Infinity));
  const changed = sums.rrf.scored.flatMap((r, i) => (r.all5 === sums.bge.scored[i].all5 ? [] : set.questions.find((q) => q.id === r.id).facts.map((f, k) => [r.id, k + 1, ...['bm25', 'bge', 'rrf'].map((m) => { const p = best(m, r.id, f); return Number.isFinite(p) ? p : 'нет'; }), all('bge', i), all('rrf', i)])));
  out.push('### Вопросы, где изменилась полнота первой пятёрки', changed.length ? table(['Вопрос', 'Факт', 'BM25', 'Dense', 'Гибрид', 'Все факты у dense', 'Все факты у гибрида'], changed) : 'Таких нет.');

  const refusals = set.questions.filter((q) => q.action === 'refuse');
  if (refusals.length) out.push('### Первая пятёрка у вопросов без ответа', table(['Вопрос', 'Место', 'Раздел', 'BM25', 'Dense', 'Балл'], refusals.flatMap((q) =>
    byId.get(q.id).list.slice(0, 5).map((x, k) => [q.id, k + 1, x.section, at(x.bm25), at(x.dense), num(x.score, 5)]))));

  const other = reversedTies(set, runs); const differ = other.scored.filter((r, i) => r.hit5 !== sums.rrf.scored[i].hit5).map((r) => r.id);
  out.push(`Hit@5 при обратном порядке равных баллов: ${other.hit5}, исход изменился: ${differ.join(', ') || 'нигде'}. На выбор не влияет.`);
  out.push(`Кандидат по качеству: **${candidate(sums) === 'rrf' ? 'гибрид' : 'dense'}** (Hit@5: гибрид ${sums.rrf.hit5}, dense ${sums.bge.hit5}).`);
  return out.join('\n\n') + '\n';
}

if (isMain(import.meta.url)) {
  const a = args(); const set = loadQuestions(a.dev); const lists = loadLists(set, a.lists);
  const rrf = parseRun(fs.readFileSync(guard(path.join(a.runs ?? path.join(HERE, 'results', set.name), 'rrf.jsonl')), 'utf8'), set);
  for (const m of ['bm25', 'bge']) if (rrf.head.lists[m] !== lists[m].sha) throw new Error(`rrf.jsonl получен из другого списка ${m}`);
  const runs = { ...lists, rrf }; const bad = violations(set, runs);
  if (bad.length) throw new Error(`предсказания нарушены:\n${bad.join('\n')}`);
  process.stdout.write(`${report(set, runs)}\nПредсказания, записанные до прогона, выполнены.\n`);
}
