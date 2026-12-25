// Шаг 3. Время запроса для обоих устройств индекса и совпадение их результатов.
import { db, cache } from 'sdk';
import { searchRows, searchLists } from '../lib/lex.js';
import { queries } from '../lib/synth.js';

const now = async () => { await cache.get('tick'); return Date.now(); };

export default async function ({ ver, layout, from = 0, to = 10 }) {
  const meta = await db.get(`SELECT n, avgdl FROM x3_meta WHERE ver = ${Number(ver)}`);
  const run = layout === 'rows' ? searchRows : searchLists;
  const ms = [], postings = []; let hash = 0;
  for (const q of queries(100).slice(from, to)) {
    const t = await now();
    const r = await run(ver, q, meta);
    ms.push((await now()) - t); postings.push(r.postings);
    for (const [doc, s] of r.top) hash = (Math.imul(hash, 31) + doc * 1000 + Math.round(s * 1e6)) | 0;
  }
  return { ver, layout, from, to, ms, postings, hash };
}
