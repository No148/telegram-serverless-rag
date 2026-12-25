// Шаг 3. Сколько байт можно прочитать одним запросом и помогает ли одновременное чтение.
import { db, cache } from 'sdk';

const now = async () => { await cache.get('tick'); return Date.now(); };

export default async function ({ action, kb, parts = 1, parallel = false }) {
  if (action === 'fill') {
    await db.run('DROP TABLE IF EXISTS x3_read'); await db.run('CREATE TABLE x3_read (id INTEGER PRIMARY KEY, v BLOB)');
    for (let b = 0; b < 8; b++) {
      const p = {}; const vals = [];
      for (let i = 0; i < 256; i++) { p[`:v${i}`] = new Uint8Array(4096).fill(i); vals.push(`(${b * 256 + i},:v${i})`); }
      await db.run(`INSERT INTO x3_read VALUES ${vals.join(',')}`, p);
    }
    return { rows: 2048, mb: 8 };
  }
  if (action === 'drop') { await db.run('DROP TABLE x3_read'); return {}; }
  const n = kb / 4; const t = await now();
  const q = (i) => db.values(`SELECT id, v FROM x3_read WHERE id >= ${i * n} AND id < ${(i + 1) * n}`);
  let rows = 0; const ids = Array.from({ length: parts }, (_, i) => i);
  try {
    if (parallel) rows = (await Promise.all(ids.map(q))).reduce((a, r) => a + r.length, 0);
    else for (const i of ids) rows += (await q(i)).length;
  } catch (e) { return { kb, parts, parallel, error: e.message }; }
  return { kb, parts, parallel, rows, ms: (await now()) - t };
}
