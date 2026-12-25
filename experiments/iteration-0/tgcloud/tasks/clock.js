// Шаг 2. Движутся ли часы во время вычислений. Цикл ограничен числом итераций,
// а не временем: при замерших часах цикл по времени не закончился бы.
import { db } from 'sdk';

const work = (n) => { let x = 1; for (let i = 0; i < n; i++) x = (Math.imul(x, 1664525) + 1013904223) | 0; return x; };

export default async function ({ iterations = 1e8, slices = 10 }) {
  const hasPerf = typeof performance !== 'undefined' && typeof performance.now === 'function';
  const date = [Date.now()];
  const perf = hasPerf ? [performance.now()] : null;
  let sink = 0;
  for (let s = 0; s < slices; s++) {
    sink ^= work(iterations / slices);
    date.push(Date.now());
    if (hasPerf) perf.push(performance.now());
  }
  const beforeIo = Date.now();
  await db.get('SELECT 1 AS x');
  const afterIo = Date.now();

  // Наименьший шаг часов
  let step = null;
  const t0 = Date.now();
  for (let i = 0; i < 5e6; i++) { const t = Date.now(); if (t !== t0) { step = t - t0; break; } }
  let perfStep = null;
  if (hasPerf) {
    const p0 = performance.now();
    for (let i = 0; i < 5e6; i++) { const p = performance.now(); if (p !== p0) { perfStep = p - p0; break; } }
  }
  return {
    iterations, sink,
    dateElapsed: date[date.length - 1] - date[0],
    dateSlices: date.slice(1).map((t, i) => t - date[i]),
    perfElapsed: hasPerf ? perf[perf.length - 1] - perf[0] : null,
    ioGap: afterIo - beforeIo, dateStep: step, perfStep, startedAt: date[0],
  };
}
