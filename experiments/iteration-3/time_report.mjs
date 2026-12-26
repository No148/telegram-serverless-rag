// Время гибрида и dense из одних и тех же запросов, цена гибрида и пороги: node time_report.mjs [results/stand-page.jsonl]
// Ожидание прибавляем как в docs/benchmark.md: max(0, ожидание − медиана ожидания последовательной серии).
import path from 'node:path';
import { isMain } from '../iteration-2/data.mjs';
import { analyse as analyseLists, cells, loadSeries, print as printLists, q, table, wait } from '../iteration-2/time_report.mjs';
import { HERE } from './fuse.mjs';

export const LIMIT_MS = 500; export const LIMIT_ERRORS = 0.01;
const EMBED = 1, BM25 = 2, LEX = 3, TOTAL = 7, RRF = 8;

/** list: серии realAsk в виде { info, rows }. Обязательные серии те, где вопросы шли через модель. */
export function analyse(list) {
  const asked = list.filter((s) => s.info.name === 'realAsk'); const live = (s) => !s.info.input.saved;
  const base = (s) => asked.filter((x) => x.info.parallel === 1 && live(x) === live(s)).flatMap((x) => x.rows.filter((r) => !r[5]).map(wait));
  return asked.map((s) => {
    const ok = s.rows.filter((r) => !r[5]); if (ok.some((r) => r[7].length !== 9)) throw new Error(`${s.info.title}: серия снята кодом без RRF`);
    const waits = base(s); if (!waits.length) throw new Error(`${s.info.title}: нет последовательной серии`);
    const med = q(waits, 0.5); const extra = (r) => Math.max(0, wait(r) - med); const done = ok.filter((r) => r[10] === 'ok' || r[10] === 'saved'); const cost = (r) => r[7][BM25] + r[7][LEX] + r[7][RRF];
    const of = (f) => done.map(f); const p95 = (a) => q(a, 0.95);
    const hybrid = of((r) => r[7][TOTAL] - r[7][EMBED] + extra(r)); const dense = of((r) => r[7][TOTAL] - r[7][EMBED] - cost(r) + extra(r));
    const times = {
      'Гибрид вместе с эмбеддингом': of((r) => r[7][TOTAL] + extra(r)), 'Dense вместе с эмбеддингом': of((r) => r[7][TOTAL] - cost(r) + extra(r)),
      'Гибрид без эмбеддинга': hybrid, 'Dense без эмбеддинга': dense, 'Цена гибрида': of(cost), 'из неё RRF': of((r) => r[7][RRF]),
    };
    // Потерянный запуск, ошибка запроса и неверный ответ остаются в знаменателе. Сбои модели считаются отдельно
    const lost = s.info.count - s.rows.length; const failed = s.rows.length - ok.length; const wrong = ok.filter((r) => !r[6]).length; const errors = lost + failed + wrong;
    const pass = (a) => ({ p95: p95(a), time: a.length > 0 && p95(a) <= LIMIT_MS });
    return {
      title: s.info.title, at: s.info.at, parallel: s.info.parallel, required: live(s), tries: s.info.count, lost, failed, wrong, errors, model: { timeout: ok.filter((r) => r[10] === 'timeout').length, error: ok.filter((r) => r[10] === 'error').length },
      times, hybrid: pass(hybrid), dense: pass(dense), plain: p95(of((r) => r[7][TOTAL] - r[7][EMBED])), errorsOk: errors <= s.info.count * LIMIT_ERRORS,
    };
  });
}
/** Прошёл ли режим оба порога во всех обязательных сериях. null: какой-то из серий нет или она неполная по числу запросов. */
export function verdict(result, mode) {
  const need = result.filter((s) => s.required);
  if (![1, 5].every((p) => need.some((s) => s.parallel === p && s.tries >= 100))) return null;
  return need.every((s) => s[mode].time && s.errorsOk);
}
export function print(result) {
  const out = []; const say = (x) => (x ? 'пройдено' : 'НЕ ПРОЙДЕНО');
  for (const s of result) out.push(`## ${s.title}`, `${s.at}. Запросов ${s.tries}: потеряно ${s.lost}, ошибок ${s.failed}, неверных ответов ${s.wrong}. Модель: тайм-аутов ${s.model.timeout}, ошибок ${s.model.error}.`,
    table(['Время, мс', 'Запросов', 'p50', 'p95', 'Наибольшее'], Object.entries(s.times).map(([k, v]) => [k, ...cells(v)])),
    [`- p95 гибрида без эмбеддинга: ${say(s.hybrid.time)}, без прибавленного ожидания ${s.plain === undefined ? 'нет' : Math.round(s.plain)} мс`, `- p95 dense без эмбеддинга: ${say(s.dense.time)}`, `- ошибок поиска ${s.errors} из ${s.tries}: ${say(s.errorsOk)}`].join('\n'));
  const line = (name, v) => `${name}: ${v === null ? 'обязательных серий не хватает' : say(v)}`;
  out.push('## Пороги в обеих обязательных сериях', `${line('Гибрид', verdict(result, 'hybrid'))}. ${line('Dense', verdict(result, 'dense'))}.`);
  return out.join('\n\n') + '\n';
}

if (isMain(import.meta.url)) {
  const list = loadSeries(process.argv[2] ?? path.join(HERE, 'results/stand-page.jsonl'));
  process.stdout.write(`${print(analyse(list))}\n# Отдельные списки, расчёт итерации 2\n\n${printLists(analyseLists(list))}`);
}
