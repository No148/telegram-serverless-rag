// Время поиска по сериям из Mini App: node time_report.mjs [results/stand-page.jsonl]
// К времени каждого запроса прибавляем max(0, ожидание − медиана ожидания последовательной серии), как в docs/benchmark.md.
import fs from 'node:fs';
import path from 'node:path';
import { HERE, isMain } from './data.mjs';

export const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.max(0, Math.ceil(s.length * p) - 1)]; };
export const cells = (a) => (a.length ? [a.length, ...[0.5, 0.95, 1].map((p) => Math.round(q(a, p)))] : [0, '–', '–', '–']);
export const table = (head, rows) => [head, head.map((_, i) => (i ? '---:' : '---')), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
const PREP = 0, EMBED = 1, BM25 = 2, LEX = 3, READ = 4, COS = 5, DENSE = 6, TOTAL = 7;
export const wait = (r) => r[2] - r[1] - (r[4] - r[3]);

/** list: серии realAsk и control в виде { info, rows }. */
export function analyse(list) {
  const base = {}; const kind = (s) => `${s.info.name}${s.info.input.saved ? '/saved' : ''}`;
  for (const s of list) if (s.info.parallel === 1) (base[kind(s)] ??= []).push(...s.rows.filter((r) => !r[5]).map(wait));
  return list.map((s) => {
    const ok = s.rows.filter((r) => !r[5]); const med = q(base[kind(s)] ?? [0], 0.5); const extra = (r) => Math.max(0, wait(r) - med);
    const out = { title: s.info.title, at: s.info.at, parallel: s.info.parallel, saved: !!s.info.input.saved, tries: s.rows.length, failed: s.rows.length - ok.length, wrong: ok.filter((r) => !r[6]).length, stop: s.info.stop, hidden: s.info.hidden };
    if (s.info.name !== 'realAsk') return { ...out, control: ok.map((r) => r[4] - r[3] + extra(r)) };
    const versions = [...new Set(ok.map((r) => r[9]))]; if (versions.length > 1) throw new Error(`в серии разные версии корпуса: ${versions.join(', ')}`);
    const by = (state) => ok.filter((r) => r[10] === state); const done = [...by('ok'), ...by('saved')]; const sum = (r, ...k) => k.reduce((a, i) => a + r[7][i], 0) + extra(r);
    const times = {
      BM25: ok.map((r) => sum(r, PREP, BM25, LEX)), Dense: by('ok').map((r) => sum(r, EMBED, PREP, READ, COS, DENSE)), 'Dense без эмбеддинга': done.map((r) => sum(r, PREP, READ, COS, DENSE)),
      Эмбеддинг: by('ok').map((r) => r[7][EMBED]), 'Эмбеддинг, первый запрос с вопросом': by('ok').filter((r) => r[0] < 20).map((r) => r[7][EMBED]), 'Эмбеддинг, повторы': by('ok').filter((r) => r[0] >= 20).map((r) => r[7][EMBED]),
      'Ответ при отказе модели': [...by('timeout'), ...by('error')].map((r) => sum(r, TOTAL)),
    };
    const counts = { ok: by('ok').length, timeout: by('timeout').length, error: by('error').length, dense: done.length };
    const p95 = q(times['Dense без эмбеддинга'], 0.95); const notes = [];
    if (counts.timeout + counts.error > s.rows.length / 100) notes.push('сбоев модели больше 1 из 100: нужны 100 вызовов без срока ожидания');
    if (!out.saved && counts.dense < s.rows.length * 0.95) notes.push('векторный поиск меньше чем в 95 % запросов: нужна запасная серия');
    notes.push(`поиск без эмбеддинга p95 ${p95 === undefined ? 'нет' : Math.round(p95)} мс при пороге 500, ${p95 <= 500 ? 'пройдено' : 'НЕ ПРОЙДЕНО'}`, `ошибок поиска ${out.failed} из ${out.tries}, ${out.failed <= s.rows.length / 100 ? 'пройдено' : 'НЕ ПРОЙДЕНО'}`);
    return { ...out, ver: versions[0], times, counts, notes };
  });
}
/** Серии с вопросами из сохранённого ответа tasks/step2_read, по времени. */
export function loadSeries(file) {
  const entries = new Map();
  for (const l of fs.readFileSync(file, 'utf8').trim().split('\n')) for (const [k, v] of JSON.parse(l).result?.entries ?? []) entries.set(k, v);
  const list = [...entries].filter(([k, v]) => k.startsWith('series:') && (v.info.name === 'realAsk' || /вопросы/i.test(v.info.title))).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => v);
  if (!list.length) throw new Error('серий с вопросами нет');
  return list;
}
export function print(result) {
  const out = [];
  for (const s of result) {
    out.push(`## ${s.title}${s.ver ? `, версия ${s.ver}` : ''}`, `${s.at}. Попыток ${s.tries}, ошибок запроса ${s.failed}, неверных ответов ${s.wrong}${s.stop ? `, остановлено: ${s.stop}` : ''}${s.hidden ? ', страница была скрыта' : ''}.`);
    if (s.control) { out.push(table(['Время, мс', 'Запросов', 'p50', 'p95', 'Наибольшее'], [['Пустой запрос', ...cells(s.control)]])); continue; }
    out.push(`Эмбеддинг: успешно ${s.counts.ok}, тайм-аутов ${s.counts.timeout}, ошибок ${s.counts.error}. Векторный поиск выполнен ${s.counts.dense} раз.`,
      table(['Время, мс', 'Запросов', 'p50', 'p95', 'Наибольшее'], Object.entries(s.times).map(([k, v]) => [k, ...cells(v)])), s.notes.map((n) => `- ${n}`).join('\n'));
  }
  return out.join('\n\n') + '\n';
}

if (isMain(import.meta.url)) {
  const list = loadSeries(process.argv[2] ?? path.join(HERE, 'results/stand-page.jsonl')); process.stdout.write(print(analyse(list)));
}
