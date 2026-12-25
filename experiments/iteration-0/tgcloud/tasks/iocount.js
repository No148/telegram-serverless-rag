// Шаг 2. Что обрывает длинный запуск: число обращений или общее время.
import { db, cache } from 'sdk';

export default async function ({ kind, count }) {
  const t0 = Date.now();
  const call = kind === 'db' ? () => db.get('SELECT 1 AS x') : () => cache.get('tick');
  let done = 0, error = null, marks = [];
  try { for (; done < count; done++) { await call(); if (done % 500 === 0) marks.push(Date.now() - t0); } }
  catch (e) { error = `${e?.name}: ${e?.message}`; }
  return { kind, count, done, error, marks, elapsed: Date.now() - t0 };
}
