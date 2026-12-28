// Пересмотр оценок после того, как пороги открыли. Слепая разметка results/grades.jsonl не меняется, поправки лежат в results/review.jsonl.
//   node review.mjs    таблицы и решение с поправками. Модели не вызывает, нужна локальная сборка корпуса
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../iteration-2/data.mjs';
import { load, report } from './threshold.mjs';

/** review: [{ key, was, unsupported, note }]. was: слепая оценка, чтобы поправка не легла на другую разметку. */
export function revise(grades, review) {
  const byKey = new Map(review.map((r) => [r.key, r])); const known = new Set(grades.map((g) => g.key));
  if (byKey.size !== review.length || review.some((r) => !known.has(r.key))) throw new Error('повторная или лишняя поправка');
  return grades.map((g) => { const r = byKey.get(g.key); if (!r) return g; if (r.was !== g.unsupported || typeof r.unsupported !== 'boolean') throw new Error(`${g.key}: поправка не подходит к оценке`); return { ...g, unsupported: r.unsupported, note: r.note }; });
}
if (isMain(import.meta.url)) {
  const read = (name) => fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'results', name), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  process.stdout.write(report(load(), read('answers.jsonl').slice(1), revise(read('grades.jsonl'), read('review.jsonl'))));
}
