// Шаг 3. Предел прочитанных строк на настоящей таблице и цена чтения строки.
import { db } from 'sdk';

export default async function ({ action, rows, limit }) {
  if (action === 'fill') {
    await db.run('DROP TABLE IF EXISTS x3_rows');
    await db.run('CREATE TABLE x3_rows (id INTEGER PRIMARY KEY, grp INTEGER, tf INTEGER)');
    const step = 10000;
    for (let from = 0; from < rows; from += step) {
      await db.run(`WITH RECURSIVE c(x) AS (SELECT ${from + 1} UNION ALL SELECT x + 1 FROM c WHERE x < ${Math.min(rows, from + step)}) INSERT INTO x3_rows SELECT x, x % 10, x % 7 FROM c`);
    }
    return { rows: (await db.get('SELECT max(id) AS n FROM x3_rows')).n };
  }
  if (action === 'drop') { await db.run('DROP TABLE x3_rows'); return {}; }
  const t0 = Date.now();
  const r = await db.get(`SELECT sum(tf) AS s, count(*) AS n FROM (SELECT tf FROM x3_rows WHERE id <= ${Number(limit)})`);
  const aggregateMs = Date.now() - t0;
  const t1 = Date.now();
  const list = await db.values(`SELECT id, tf FROM x3_rows WHERE id <= ${Math.min(limit, 5000)}`);
  return { limit, n: r.n, aggregateMs, fetched: list.length, fetchMs: Date.now() - t1 };
}
