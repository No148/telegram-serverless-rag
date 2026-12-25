// Шаг 3. Запасной вариант без FTS5: по строке на вхождение, расчёт в JS.
import { db } from 'sdk';
import { invert, tokenize, idf, partial } from '../lib/bm25.js';

export default async function ({ docs, queries }) {
  await db.run('DROP TABLE IF EXISTS x3_post');
  await db.run('CREATE TABLE x3_post (term TEXT, doc INTEGER, tf INTEGER, dl INTEGER, PRIMARY KEY (term, doc)) WITHOUT ROWID');
  const ix = invert(docs);
  const rows = [];
  for (const [term, m] of ix.post) for (const [doc, tf] of m) rows.push([term, doc, tf, ix.len.get(doc)]);
  for (let i = 0; i < rows.length; i += 100) {
    const part = rows.slice(i, i + 100); const p = {};
    part.forEach((r, k) => r.forEach((v, c) => { p[`:p${k}_${c}`] = v; }));
    await db.run(`INSERT INTO x3_post VALUES ${part.map((_, k) => `(:p${k}_0,:p${k}_1,:p${k}_2,:p${k}_3)`).join(',')}`, p);
  }
  const search = []; // пары, а не объект: платформа не возвращает объекты с числовыми ключами вроде '429'
  for (const q of queries) {
    const terms = [...new Set(tokenize(q))]; const p = {};
    terms.forEach((t, i) => { p[`:t${i}`] = t; });
    const hits = await db.values(`SELECT term, doc, tf, dl FROM x3_post WHERE term IN (${terms.map((_, i) => `:t${i}`).join(',')})`, p);
    const df = {}; for (const [t] of hits) df[t] = (df[t] ?? 0) + 1;
    const score = new Map();
    for (const [t, doc, tf, dl] of hits) score.set(doc, (score.get(doc) ?? 0) + partial(idf(ix.n, df[t]), tf, dl, ix.avgdl));
    search.push([q, [...score].sort((a, b) => b[1] - a[1] || a[0] - b[0])]);
  }
  await db.run('DROP TABLE x3_post');
  return { postings: rows.length, search };
}
