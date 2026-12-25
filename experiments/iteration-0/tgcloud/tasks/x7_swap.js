// Шаг 7.3. Переключение полного индекса под гибридными запросами.
import { db } from 'sdk';
import { search } from '../lib/hybrid.js';
import { now } from '../lib/clock.js';

const CFG = ['f32', 1024, 'blk'];
export default async function ({ role, startAt, plan = [], untilMs = 1700, n = 0 }) {
  if (role === 'set') { await db.run('INSERT OR REPLACE INTO x7_active VALUES (1, :v)', { ':v': plan[0][1] }); return db.get('SELECT ver FROM x7_active'); }
  if (role === 'writer') {
    const log = [];
    for (const [at, ver] of plan) { while ((await now()) < startAt + at); const t = await now(); await db.run('UPDATE x7_active SET ver = :v WHERE id = 1', { ':v': ver }); log.push([ver, t - startAt, (await now()) - t]); }
    return { role, log };
  }
  const seen = []; const ms = []; const errors = []; let right = 0; let reads = 0;
  while ((await now()) < startAt);
  while ((await now()) < startAt + untilMs && reads < 35) {
    reads++;
    try { const r = await search({ i: n * 100 + reads, cfg: CFG }); right += r.right; ms.push(r.ms.total); if (seen.at(-1)?.[0] !== r.ver) seen.push([r.ver, r.start - startAt]); }
    catch (e) { errors.push(String(e.message).slice(0, 120)); }
  }
  return { role, reads, right, errors, seen, ms };
}
