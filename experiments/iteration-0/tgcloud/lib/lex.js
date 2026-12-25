// Два устройства лексического индекса. rows: строка на вхождение.
// lists: на слово один BLOB, 4 байта на вхождение: номер (16 бит), частота (8), длина (8).
import { db } from 'sdk';
import { chunk } from './synth.js';
import { idf, partial } from './bm25.js';

export async function setup() {
  await db.run('CREATE TABLE IF NOT EXISTS x3_rowsix (ver INTEGER, term TEXT, doc INTEGER, tf INTEGER, dl INTEGER, PRIMARY KEY (ver, term, doc)) WITHOUT ROWID');
  await db.run('CREATE TABLE IF NOT EXISTS x3_lists (ver INTEGER, term TEXT, df INTEGER, list BLOB, PRIMARY KEY (ver, term)) WITHOUT ROWID');
  await db.run('CREATE TABLE IF NOT EXISTS x3_meta (ver INTEGER PRIMARY KEY, n INTEGER, avgdl REAL, terms INTEGER)');
  await db.run('CREATE TABLE IF NOT EXISTS x3_active (id INTEGER PRIMARY KEY, ver INTEGER)');
}
export function countTerms(version, id) {
  const tf = new Map(); const words = chunk(version, id);
  for (const w of words) tf.set(w, (tf.get(w) ?? 0) + 1);
  return { tf, dl: words.length };
}
const rank = (score) => [...score].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 20);
const names = (terms) => { const p = {}; terms.forEach((t, i) => { p[`:t${i}`] = t; }); return [p, terms.map((_, i) => `:t${i}`).join(',')]; };

export async function searchRows(ver, terms, meta) {
  const [p, inList] = names(terms);
  const hits = await db.values(`SELECT term, doc, tf, dl FROM x3_rowsix WHERE ver = :ver AND term IN (${inList})`, { ...p, ':ver': ver });
  const df = new Map(); for (const h of hits) df.set(h[0], (df.get(h[0]) ?? 0) + 1);
  const score = new Map();
  for (const [t, doc, tf, dl] of hits) score.set(doc, (score.get(doc) ?? 0) + partial(idf(meta.n, df.get(t)), tf, dl, meta.avgdl));
  return { top: rank(score), postings: hits.length };
}
export async function searchLists(ver, terms, meta) {
  const [p, inList] = names(terms);
  const rows = await db.values(`SELECT df, list FROM x3_lists WHERE ver = :ver AND term IN (${inList}) ORDER BY term`, { ...p, ':ver': ver });
  const score = new Map(); let postings = 0;
  for (const [df, blob] of rows) {
    const w = idf(meta.n, df); const a = new Uint32Array(blob.buffer, blob.byteOffset, blob.byteLength / 4); postings += a.length;
    for (const e of a) { const doc = e >>> 16; score.set(doc, (score.get(doc) ?? 0) + partial(w, (e >>> 8) & 255, e & 255, meta.avgdl)); }
  }
  return { top: rank(score), postings };
}
