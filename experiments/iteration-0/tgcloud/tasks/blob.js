// Шаг 3. BLOB: байты возвращаются без искажений, наибольший размер значения.
import { db } from 'sdk';

export default async function ({ sizes }) {
  await db.run('CREATE TABLE IF NOT EXISTS x3_blob (id INTEGER PRIMARY KEY, v BLOB)');
  const out = [];
  for (const [i, size] of sizes.entries()) {
    const src = new Uint8Array(size);
    for (let j = 0; j < size; j++) src[j] = (j * 31 + (j >> 8)) & 255;
    const r = { size };
    try {
      const t0 = Date.now();
      await db.run('INSERT OR REPLACE INTO x3_blob(id, v) VALUES (:i, :v)', { ':i': i, ':v': src });
      r.writeMs = Date.now() - t0;                 // включает заполнение массива
      const t1 = Date.now();
      const got = (await db.get('SELECT v FROM x3_blob WHERE id = :i', { ':i': i })).v;
      r.readMs = Date.now() - t1;
      r.type = got?.constructor?.name; r.offset = got.byteOffset; r.length = got.length;
      r.same = got.length === size && got.every((b, k) => b === src[k]);
      r.float32 = got.byteOffset % 4 === 0 ? new Float32Array(got.buffer, got.byteOffset, 4).length : 'не выровнен';
    } catch (e) { r.error = `${e?.name}: ${e?.message}`; }
    out.push(r);
    if (r.error) break;
  }
  await db.run('DROP TABLE x3_blob');
  return out;
}
