// Шаг 3. Размер пачки: сколько параметров и байт проходит в одном INSERT и сколько это занимает.
import { db, cache } from 'sdk';

const now = async () => { await cache.get('tick'); return Date.now(); };

export default async function ({ rows, bytes }) {
  await db.run('CREATE TABLE IF NOT EXISTS x3_batch (id INTEGER PRIMARY KEY, v BLOB)');
  await db.run('DELETE FROM x3_batch');
  const params = {}; const values = [];
  for (let i = 0; i < rows; i++) { params[`:i${i}`] = i; params[`:v${i}`] = new Uint8Array(bytes).fill(i & 255); values.push(`(:i${i},:v${i})`); }
  const t0 = await now();
  let error = null;
  try { await db.run(`INSERT INTO x3_batch VALUES ${values.join(',')}`, params); } catch (e) { error = e.message; }
  const ms = Date.now() - t0;
  const n = (await db.get('SELECT count(*) AS n FROM x3_batch')).n;
  await db.run('DELETE FROM x3_batch');
  return { rows, bytes, totalKb: Math.round(rows * bytes / 1024), params: rows * 2, stored: n, ms, error };
}
