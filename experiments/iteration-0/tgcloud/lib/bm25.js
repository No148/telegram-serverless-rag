// Собственный BM25 по спискам вхождений. Формула и константы как в SQLite FTS5
// (k1 = 1.2, b = 0.75), поэтому результат можно сверить с локальным FTS5.
export const K1 = 1.2;
export const B = 0.75;
export const tokenize = (s) => s.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];

/** docs: [id, title, body]. Возвращает Map(term -> Map(id -> взвешенная частота)) и длины. */
export function invert(docs, titleWeight = 2) {
  const post = new Map(); const len = new Map(); let total = 0;
  for (const [id, title, body] of docs) {
    const a = tokenize(title); const b = tokenize(body);
    len.set(id, a.length + b.length); total += a.length + b.length;
    const add = (t, w) => { let p = post.get(t); if (!p) post.set(t, (p = new Map())); p.set(id, (p.get(id) ?? 0) + w); };
    for (const t of a) add(t, titleWeight);
    for (const t of b) add(t, 1);
  }
  return { post, len, avgdl: total / docs.length, n: docs.length };
}
export const idf = (n, df) => Math.max(Math.log((n - df + 0.5) / (df + 0.5)), 1e-6);
export const partial = (w, tf, dl, avgdl) => w * (tf * (K1 + 1)) / (tf + K1 * (1 - B + B * dl / avgdl));
