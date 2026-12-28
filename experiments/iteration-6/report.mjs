// Таблицы контрольного прогона и выбор режима. Корпус и ключи не нужны.
//   HOLDOUT=open node report.mjs --dev <файл разметки>
import fs from 'node:fs';
import path from 'node:path';
import { args, isMain, loadQuestions } from '../iteration-2/data.mjs';
import { summarize } from '../iteration-2/metrics.mjs';
import { parseRun } from '../iteration-2/report.mjs';
import { loadLists } from '../iteration-3/fuse.mjs';
import { analyse, verdict } from '../iteration-3/time_report.mjs';
import { loadSeries } from '../iteration-2/time_report.mjs';
import { HERE, TYPES, loadTypes } from './control.mjs';

export const TITLES = { bm25: 'BM25', bge: 'Dense, bge-m3', rrf: 'Гибрид, RRF' }; const METHODS = Object.keys(TITLES);
const TYPE_TITLES = { identifier: 'Точный идентификатор', natural: 'Естественный язык', mixed: 'Смешанный' };
const num = (x) => x.toFixed(3).replace('.', ',');
export const table = (head, rows) => [head, head.map((_, i) => (i ? '---:' : '---')), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');

/** Правило из README: гибрид становится режимом, только если полных пятёрок больше и оба порога времени и ошибок пройдены. */
export const chooseMode = (sums, timeOk) => (sums.rrf.all5 > sums.bge.all5 && timeOk === true ? 'rrf' : 'bge');
const cells = (rows) => [rows.length, ...(rows.length ? [rows.filter((r) => r.hit5).length, num(rows.reduce((s, r) => s + r.rr10, 0) / rows.length), rows.filter((r) => r.all5).length] : ['–', '–', '–'])];
/** Считает группы и сверяет их суммы с общим итогом. */
export function byType(sums, types) {
  const out = METHODS.flatMap((m) => TYPES.map((t) => ({ m, t, rows: sums[m].scored.filter((r) => types.byId.get(r.id) === t) })));
  for (const m of METHODS) for (const [key, f] of [['n', () => true], ['hit5', (r) => r.hit5], ['all5', (r) => r.all5]]) {
    const total = out.filter((x) => x.m === m).reduce((s, x) => s + x.rows.filter(f).length, 0); if (total !== sums[m][key]) throw new Error(`${m}: сумма групп по ${key} ${total}, всего ${sums[m][key]}`);
  }
  return out;
}
/** Кто что нашёл по сравнению с dense. */
export const changes = (a, b, key) => ({ gain: b.scored.filter((r, i) => r[key] && !a.scored[i][key]).map((r) => r.id), loss: b.scored.filter((r, i) => !r[key] && a.scored[i][key]).map((r) => r.id) });

export function report(set, runs, types, timeOk) {
  const sums = Object.fromEntries(METHODS.map((m) => [m, summarize(set.questions, runs[m].rows)])); const n = sums.bge.n; const lang = (s, l) => s.lang[l]?.all5 ?? s.scored.filter((r) => r.lang === l && r.all5).length;
  const list = (ids) => `${ids.length}${ids.length ? `: ${ids.join(', ')}` : ''}`; const place = (r) => r.place ?? 'нет'; const mode = chooseMode(sums, timeOk);
  return [
    `## Набор ${set.name}`, table(['Метод', `Все факты @5, из ${n}`, `Hit@5, из ${n}`, 'MRR@10', `Hit@20, из ${n}`, 'Все факты @5, RU', 'Все факты @5, EN'], METHODS.map((m) => { const s = sums[m]; return [TITLES[m], s.all5, s.hit5, num(s.mrr10), s.hit20, lang(s, 'ru'), lang(s, 'en')]; })),
    '### По типам запроса', table(['Тип', 'Метод', 'Вопросов', 'Hit@5', 'MRR@10', 'Все факты @5'], TYPES.flatMap((t) => byType(sums, types).filter((x) => x.t === t).map((x) => [TYPE_TITLES[t], TITLES[x.m], ...cells(x.rows)]))),
    '### Что меняется', table(['Сравнение', 'Метрика', 'Нашёл дополнительно', 'Потерял'], [['bge', 'rrf'], ['bge', 'bm25'], ['bm25', 'rrf']].flatMap(([a, b]) => [['all5', 'Все факты @5'], ['hit5', 'Hit@5']].map(([key, title]) => { const c = changes(sums[a], sums[b], key); return [`${TITLES[b]} против ${TITLES[a]}`, title, list(c.gain), list(c.loss)]; }))),
    '### По вопросам', table(['Вопрос', 'Язык', 'Тип', ...METHODS.map((m) => TITLES[m]), 'Все факты @5: BM25, dense, гибрид'], sums.bge.scored.map((r, i) => [r.id, r.lang, types.byId.get(r.id), ...METHODS.map((m) => place(sums[m].scored[i])), METHODS.map((m) => (sums[m].scored[i].all5 ? 'да' : 'нет')).join(', ')])),
    `Пороги времени и ошибок гибрида: ${timeOk === true ? 'пройдены' : timeOk === false ? 'не пройдены' : 'серий не хватает'}. Режим по правилу: **${mode === 'rrf' ? 'гибрид' : 'dense'}** (все факты @5: гибрид ${sums.rrf.all5}, dense ${sums.bge.all5}).`,
  ].join('\n\n') + '\n';
}
export function loadRuns(set, dir) {
  const lists = loadLists(set, dir); const rrf = parseRun(fs.readFileSync(path.join(dir, 'rrf.jsonl'), 'utf8'), set);
  for (const m of ['bm25', 'bge']) if (rrf.head.lists[m] !== lists[m].sha) throw new Error(`rrf.jsonl получен из другого списка ${m}`);
  return { ...lists, rrf };
}
/** Время измерено на итерации 3. Корпус и код поиска с тех пор не менялись, поэтому серии годятся и здесь. */
export const hybridTime = () => verdict(analyse(loadSeries(path.join(HERE, '../iteration-3/results/stand-page.jsonl'))), 'hybrid');

if (isMain(import.meta.url)) {
  const a = args(); const set = loadQuestions(a.dev);
  process.stdout.write(report(set, loadRuns(set, a.runs ?? path.join(HERE, 'results', set.name)), loadTypes(set, a.types), hybridTime()));
}
