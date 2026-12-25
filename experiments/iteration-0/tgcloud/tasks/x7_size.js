// Объём данных в таблицах x7_* и удаление лишнего. drop: список таблиц, ver: стереть набор целиком.
import { db } from 'sdk';
export default async function ({ drop = [], ver }) {
  const names = async () => (await db.values("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'x7!_%' ESCAPE '!' ORDER BY name")).flat();
  for (const t of drop) if (/^x7_[a-z0-9_]+$/.test(t)) await db.run(`DROP TABLE IF EXISTS ${t}`);
  if (ver) for (const t of await names()) {
    if (t === 'x7_active') continue;
// Удаляем по 2000 строк: 12 000 за один запрос дают rows_written limit exceeded
    const byVer = t === 'x7_lists' || t === 'x7_meta'; const key = t === 'x7_lists' ? 'ver, term, seg' : t === 'x7_meta' ? 'ver, seg' : 'id';
    const where = byVer ? `ver = ${Number(ver)}` : `id >= ${ver * 1e6} AND id < ${(Number(ver) + 1) * 1e6}`;
    while ((await db.values(`SELECT 1 FROM ${t} WHERE ${where} LIMIT 1`)).length) await db.run(`DELETE FROM ${t} WHERE (${key}) IN (SELECT ${key} FROM ${t} WHERE ${where} LIMIT 2000)`);
  }
  const out = []; let total = 0;
  for (const t of await names()) {
    if (t === 'x7_active') continue;
    const col = t === 'x7_lists' ? 'length(list) + length(term)' : t === 'x7_docs' ? 'length(body)' : t === 'x7_meta' ? '8' : 'length(v)'; const v = t === 'x7_lists' || t === 'x7_meta' ? 'ver' : 'id / 1000000';
    for (const [ver, n, b] of await db.values(`SELECT ${v}, count(*), sum(${col}) FROM ${t} GROUP BY 1`)) { out.push([t, ver, n, Math.round(b / 1024)]); total += b; }
  }
  return { totalMb: Math.round(total / 1048576 * 10) / 10, out };
}
