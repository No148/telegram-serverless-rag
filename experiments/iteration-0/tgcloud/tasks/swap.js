// Шаг 3. Переключение версии индекса одной записью под чтением.
// reader сверяет, что все строки ответа из одной версии и частоты слов именно её.
import { db, cache } from 'sdk';

const now = async () => { await cache.get('tick'); return Date.now(); };
const TERMS = ['w0', 'w1', 'w5', 'w20', 'w100'];
const IN = TERMS.map((t) => `'${t}'`).join(',');

export default async function ({ role, startAt, durationMs = 1300 }) {
  if (role === 'init') { await db.run('INSERT OR REPLACE INTO x3_active VALUES (1, 1)'); return db.get('SELECT ver FROM x3_active'); }
  if (role === 'writer') {
    const log = [];
    for (const [at, ver] of [[400, 2], [900, 1]]) {
      while ((await now()) < startAt + at);
      const t = await now();
      await db.run('UPDATE x3_active SET ver = :v WHERE id = 1', { ':v': ver });
      log.push({ ver, at: t - startAt, ms: (await now()) - t });
    }
    return { role, log };
  }
  const expect = {};
  for (const v of [1, 2]) expect[v] = (await db.values(`SELECT df FROM x3_lists WHERE ver = ${v} AND term IN (${IN}) ORDER BY term`)).flat().join();
  let reads = 0, mixed = 0, wrong = 0, errors = 0; const seen = []; const ms = [];
  while ((await now()) < startAt);
  for (;;) {
    const t = await now(); if (t > startAt + durationMs) break;
    try {
      const r = await db.values(`SELECT l.ver, l.df, l.list FROM x3_active a JOIN x3_lists l ON l.ver = a.ver WHERE a.id = 1 AND l.term IN (${IN}) ORDER BY l.term`);
      reads++; const v = r[0][0];
      if (r.some((x) => x[0] !== v)) mixed++;
      if (r.map((x) => x[1]).join() !== expect[v]) wrong++;
      if (seen.at(-1)?.ver !== v) seen.push({ ver: v, at: t - startAt });
    } catch (e) { errors++; if (errors > 5) break; }
    ms.push((await now()) - t);
  }
  ms.sort((a, b) => a - b);
  return { role, reads, mixed, wrong, errors, seen, p50: ms[ms.length >> 1], p95: ms[Math.floor(ms.length * 0.95)], max: ms.at(-1), differ: expect[1] !== expect[2] };
}
