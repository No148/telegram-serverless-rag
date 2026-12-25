// Шаг 3. Заполнение индекса. rows строится частями, lists целиком за один запуск.
import { db, cache } from 'sdk';
import { setup, countTerms } from '../lib/lex.js';

const now = async () => { await cache.get('tick'); return Date.now(); };

export default async function ({ layout, ver, from = 1, to, batch = 5000 }) {
  await setup();
  const t0 = await now();
  let written = 0;
  if (layout === 'rows') {
    const rows = [];
    for (let id = from; id <= to; id++) { const { tf, dl } = countTerms(ver, id); for (const [t, f] of tf) rows.push([t, id, f, dl]); }
    const t1 = await now();
    for (let i = 0; i < rows.length; i += batch) {
      await db.run(`INSERT OR REPLACE INTO x3_rowsix SELECT ${Number(ver)}, value ->> 0, value ->> 1, value ->> 2, value ->> 3 FROM json_each(:j)`, { ':j': JSON.stringify(rows.slice(i, i + batch)) });
      written += Math.min(batch, rows.length - i);
    }
    return { layout, ver, from, to, written, prepareMs: t1 - t0, writeMs: (await now()) - t1 };
  }
  const post = new Map(); let total = 0;
  for (let id = 1; id <= to; id++) {
    const { tf, dl } = countTerms(ver, id); total += dl;
    for (const [t, f] of tf) { let l = post.get(t); if (!l) post.set(t, (l = [])); l.push(((id << 16) | (Math.min(f, 255) << 8) | dl) >>> 0); }
  }
  const t1 = await now();
  const all = [...post]; let bytes = 0;
  for (let i = 0; i < all.length; i += 400) {
    const part = all.slice(i, i + 400); const p = {};
    part.forEach(([t, l], k) => { p[`:t${k}`] = t; p[`:l${k}`] = new Uint8Array(new Uint32Array(l).buffer); bytes += l.length * 4; });
    await db.run(`INSERT OR REPLACE INTO x3_lists VALUES ${part.map(([, l], k) => `(${Number(ver)},:t${k},${l.length},:l${k})`).join(',')}`, p);
    written += part.length;
  }
  await db.run('INSERT OR REPLACE INTO x3_meta VALUES (:v, :n, :a, :t)', { ':v': ver, ':n': to, ':a': total / to, ':t': all.length });
  return { layout, ver, to, written, postings: [...post.values()].reduce((a, l) => a + l.length, 0), kb: Math.round(bytes / 1024), prepareMs: t1 - t0, writeMs: (await now()) - t1 };
}
