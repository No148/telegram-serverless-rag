// Шаг 7. Полный поиск: BM25 по спискам, близость векторов, RRF, тексты найденного.
// Набор данных (ver) лежит в общих таблицах, у каждого формата векторов таблица своя.
import { db } from 'sdk';
import { rng, chunk, queries } from './synth.js';
import { idf, partial } from './bm25.js';
import { now } from './clock.js';

export const BLOCK = 256; const MB = 1 << 20; const TOP = 50; const RRF_K = 60; export const READS = 8;
export const KEY = 1e6; // id строки = ver * KEY + номер фрагмента (или блока)

/** cfg = [формат, размерность, способ]. Имя таблицы собираем только из известных значений.
 *  space: x7 — искусственный корпус, r1 — реальный (lib/real.js). */
export function table([fmt, dim, layout], space = 'x7') {
  if (!['x7', 'r1'].includes(space) || !['f32', 'i8'].includes(fmt) || ![1024, 768, 512].includes(dim) || !['row', 'blk'].includes(layout)) throw new Error('неизвестная конфигурация');
  return `${space}_${fmt}_${dim}_${layout}`;
}
const bytesOf = ([fmt, dim]) => (fmt === 'f32' ? 4 : 1) * dim;

export async function setup(cfg) {
  await db.run('CREATE TABLE IF NOT EXISTS x7_lists (ver INTEGER, term TEXT, seg INTEGER, df INTEGER, list BLOB, PRIMARY KEY (ver, term, seg)) WITHOUT ROWID');
  await db.run('CREATE TABLE IF NOT EXISTS x7_meta (ver INTEGER, seg INTEGER, n INTEGER, total INTEGER, PRIMARY KEY (ver, seg)) WITHOUT ROWID');
  await db.run('CREATE TABLE IF NOT EXISTS x7_docs (id INTEGER PRIMARY KEY, title TEXT, body TEXT)');
  await db.run('CREATE TABLE IF NOT EXISTS x7_active (id INTEGER PRIMARY KEY, ver INTEGER)');
  if (cfg) await db.run(`CREATE TABLE IF NOT EXISTS ${table(cfg)} (id INTEGER PRIMARY KEY, ${cfg[2] === 'row' ? 'norm REAL, ' : ''}v BLOB)`);
}

// Векторы. Основа всегда 1024 числа, меньшая размерность получается сокращением и новой нормировкой.
function base(ver, id) { const r = rng(ver * 1000003 + id * 7919 + 17); const a = new Float32Array(1024); for (let i = 0; i < 1024; i++) a[i] = r() * 2 - 1; return a; }
function pack(a, fmt, dim) {
  let s = 0; let m = 0;
  for (let i = 0; i < dim; i++) { s += a[i] * a[i]; m = Math.max(m, Math.abs(a[i])); }
  if (fmt === 'f32') { const v = new Float32Array(dim); const k = 1 / Math.sqrt(s); for (let i = 0; i < dim; i++) v[i] = a[i] * k; return { v, norm: 1 }; }
  const v = new Int8Array(dim); let q = 0;
  for (let i = 0; i < dim; i++) { v[i] = Math.round(a[i] * 127 / m); q += v[i] * v[i]; }
  return { v, norm: Math.sqrt(q) };
}
const raw = (x) => new Uint8Array(x.buffer, x.byteOffset, x.byteLength);

/** Вектор вопроса: искажённый вектор известного фрагмента. Он обязан оказаться первым. */
export function question(ver, size, i, fmt, dim) {
  const r = rng(9000 + i); const target = 1 + Math.floor(r() * size); const a = base(ver, target);
  for (let k = 0; k < 1024; k++) a[k] += (r() * 2 - 1) * 0.8;
  return { target, ...pack(a, fmt, dim) };
}

export async function buildVectors(ver, size, cfg, from, to, space) {
  const [fmt, dim, layout] = cfg; const t = table(cfg, space); const b = bytesOf(cfg); let bytes = 0;
  if (layout === 'row') {
    const per = Math.min(1000, Math.floor(MB / b));
    for (let id = from; id <= to; id += per) {
      const p = {}; const vals = [];
      for (let k = id; k < id + per && k <= to; k++) { const { v, norm } = pack(base(ver, k), fmt, dim); p[`:v${k}`] = raw(v); p[`:n${k}`] = norm; vals.push(`(${ver * KEY + k},:n${k},:v${k})`); bytes += b; }
      await db.run(`INSERT OR REPLACE INTO ${t} VALUES ${vals.join(',')}`, p);
    }
    return bytes;
  }
  // Блок: 256 векторов подряд, у int8 перед ними 256 длин по 4 байта
  if ((from - 1) % BLOCK) throw new Error('блок должен начинаться с границы');
  for (let id = from; id <= to; id += BLOCK) {
    const count = Math.min(BLOCK, size - id + 1); const head = fmt === 'i8' ? count * 4 : 0;
    const out = new Uint8Array(head + count * b); const norms = head ? new Float32Array(out.buffer, 0, count) : null;
    for (let k = 0; k < count; k++) { const { v, norm } = pack(base(ver, id + k), fmt, dim); out.set(raw(v), head + k * b); if (norms) norms[k] = norm; }
    await db.run(`INSERT OR REPLACE INTO ${t} VALUES (:i, :v)`, { ':i': ver * KEY + (id - 1) / BLOCK, ':v': out }); bytes += out.length;
  }
  return bytes;
}

/** Добавляет слова фрагмента в списки вхождений. Длина лежит в младших 8 битах, поэтому больше 255 нельзя. */
export function addPostings(post, id, words) {
  const dl = words.length; const tf = new Map();
  if (dl > 255) throw new Error(`фрагмент ${id}: ${dl} слов, предел 255`);
  for (const w of words) tf.set(w, (tf.get(w) ?? 0) + 1);
  for (const [t, f] of tf) { let l = post.get(t); if (!l) post.set(t, (l = [])); l.push(((id << 16) | (Math.min(f, 255) << 8) | dl) >>> 0); }
}
export async function saveLists(post, ver, seg, space = 'x7') {
  let bytes = 0; const all = [...post];
  for (let i = 0; i < all.length; i += 400) {
    const p = {}; const part = all.slice(i, i + 400);
    part.forEach(([t, l], k) => { p[`:t${k}`] = t; p[`:l${k}`] = raw(new Uint32Array(l)); bytes += l.length * 4; });
    await db.run(`INSERT OR REPLACE INTO ${space}_lists VALUES ${part.map(([, l], k) => `(${ver},:t${k},${seg},${l.length},:l${k})`).join(',')}`, p);
  }
  return bytes;
}

export async function buildText(ver, seg, from, to) {
  const post = new Map(); let total = 0; const docs = [];
  for (let id = from; id <= to; id++) {
    const words = chunk(ver, id); total += words.length; addPostings(post, id, words);
    docs.push([ver * KEY + id, `v${ver} фрагмент ${id}`, words.join(' ')]);
  }
  const bytes = await saveLists(post, ver, seg);
  for (let i = 0; i < docs.length; i += 500) await db.run('INSERT OR REPLACE INTO x7_docs SELECT value ->> 0, value ->> 1, value ->> 2 FROM json_each(:j)', { ':j': JSON.stringify(docs.slice(i, i + 500)) });
  await db.run(`INSERT OR REPLACE INTO x7_meta VALUES (${ver}, ${seg}, ${to - from + 1}, ${total})`);
  return bytes;
}

// Поиск
export const rank = (score, limit = TOP) => [...score].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, limit);

/** limit: сколько лучших фрагментов вернуть, Infinity даёт полный список. */
export async function bm25(ver, words, meta, space = 'x7', limit = TOP) {
  const p = { ':ver': ver }; words.forEach((w, i) => { p[`:t${i}`] = w; });
  const rows = await db.values(`SELECT term, df, list FROM ${space}_lists WHERE ver = :ver AND term IN (${words.map((_, i) => `:t${i}`).join(',')}) ORDER BY term, seg`, p);
  const df = new Map(); for (const [t, d] of rows) df.set(t, (df.get(t) ?? 0) + d);
  const score = new Map(); const avgdl = meta.total / meta.n;
  for (const [t, , blob] of rows) {
    const w = idf(meta.n, df.get(t)); const a = view(blob, Uint32Array);
    for (const e of a) { const doc = e >>> 16; score.set(doc, (score.get(doc) ?? 0) + partial(w, (e >>> 8) & 255, e & 255, avgdl)); }
  }
  return rank(score, limit);
}
function view(u8, Type, offset = 0, length = (u8.byteLength - offset) / Type.BYTES_PER_ELEMENT) {
  const at = u8.byteOffset + offset;
  return at % Type.BYTES_PER_ELEMENT ? new Type(u8.slice(offset, offset + length * Type.BYTES_PER_ELEMENT).buffer) : new Type(u8.buffer, at, length);
}
export async function readVectors(ver, size, cfg, reads, space) {
  const [, , layout] = cfg; const t = table(cfg, space); const b = bytesOf(cfg); const jobs = [];
  const unit = layout === 'row' ? 1 : BLOCK; const per = Math.max(1, Math.floor(MB / (b * unit))); const units = Math.ceil(size / unit); const first = layout === 'row' ? 1 : 0;
  for (let i = first; i < units + first; i += per) jobs.push(`SELECT ${layout === 'row' ? 'id, norm, v' : 'id, 0, v'} FROM ${t} WHERE id >= ${ver * KEY + i} AND id < ${ver * KEY + Math.min(i + per, units + first)} ORDER BY id`);
  const out = new Array(jobs.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(reads, jobs.length) }, async () => { while (next < jobs.length) { const k = next++; out[k] = await db.values(jobs[k]); } }));
  return out;
}
function dotF32(a, from, q, dim) { let s0 = 0, s1 = 0, s2 = 0, s3 = 0; for (let i = 0; i < dim; i += 4) { const k = from + i; s0 += a[k] * q[i]; s1 += a[k + 1] * q[i + 1]; s2 += a[k + 2] * q[i + 2]; s3 += a[k + 3] * q[i + 3]; } return s0 + s1 + s2 + s3; }
function dotI8(a, from, q, dim) { let s = 0; for (let i = 0; i < dim; i += 4) { const k = from + i; s = (s + a[k] * q[i] + a[k + 1] * q[i + 1] + a[k + 2] * q[i + 2] + a[k + 3] * q[i + 3]) | 0; } return s; }

/** ids и scores идут парами по убыванию близости, seen: сколько векторов просмотрено. */
export function nearest(parts, ver, size, [fmt, dim, layout], q, limit = TOP) {
  const ids = []; const sc = []; let min = -Infinity; let seen = 0;
  const put = (id, s) => { // держим limit лучших по убыванию
    seen++; if (ids.length === limit && s <= min) return;
    let i = ids.length === limit ? limit - 1 : ids.length; while (i > 0 && sc[i - 1] < s) { ids[i] = ids[i - 1]; sc[i] = sc[i - 1]; i--; }
    ids[i] = id; sc[i] = s; min = sc[ids.length - 1];
  };
  const Type = fmt === 'f32' ? Float32Array : Int8Array; const dot = fmt === 'f32' ? dotF32 : dotI8;
  for (const rows of parts) for (const [rowId, norm, blob] of rows) {
    const k = rowId - ver * KEY;
    if (layout === 'row') { put(k, dot(view(blob, Type), 0, q, dim) / norm); continue; }
    const count = Math.min(BLOCK, size - k * BLOCK); const head = fmt === 'i8' ? count * 4 : 0;
    const norms = head ? view(blob, Float32Array, 0, count) : null; const a = view(blob, Type, head);
    for (let j = 0; j < count; j++) put(k * BLOCK + j + 1, dot(a, j * dim, q, dim) / (norms ? norms[j] : 1));
  }
  return { ids, scores: sc, seen };
}

export function fuse(lex, ids) {
  const fused = new Map(); lex.forEach(([id], k) => fused.set(id, 1 / (RRF_K + k + 1))); ids.forEach((id, k) => fused.set(id, (fused.get(id) ?? 0) + 1 / (RRF_K + k + 1)));
  return rank(fused, 5);
}

/** Один гибридный запрос номер i. Части идут последовательно, поэтому время каждой видно отдельно.
 *  ver не задан: версию один раз читаем из x7_active и дальше используем только её. */
export async function search({ i, cfg, ver, reads = READS }) {
  const t0 = await now();
  const [m] = await db.values(`SELECT ver, sum(n), sum(total) FROM x7_meta WHERE ver = ${ver ? Number(ver) : '(SELECT ver FROM x7_active WHERE id = 1)'}`);
  const v = m[0]; const meta = { n: m[1], total: m[2] };
  const q = question(v, meta.n, i, cfg[0], cfg[1]); const words = queries(100)[i % 100];
  const t1 = await now(); const lex = await bm25(v, words, meta);
  const t2 = await now(); const parts = await readVectors(v, meta.n, cfg, reads);
  const t3 = await now(); const near = nearest(parts, v, meta.n, cfg, q.v);
  const t4 = await now();
  const top = fuse(lex, near.ids);
  const t5 = await now();
  const docs = new Map(await db.values(`SELECT id, title || char(10) || body FROM x7_docs WHERE id IN (${top.map(([id]) => v * KEY + id).join(',')})`));
  const found = top.map(([id, score]) => ({ id, score, text: docs.get(v * KEY + id) }));
  const t6 = await now();
  // Проверка правильности: прочитаны все векторы, искомый фрагмент первый, все тексты из той же версии
  const right = near.seen === meta.n && near.ids[0] === q.target && found.every((f) => f.text?.startsWith(`v${v} `));
  return { ver: v, right, found, ms: { prep: t1 - t0, bm25: t2 - t1, read: t3 - t2, cos: t4 - t3, rrf: t5 - t4, docs: t6 - t5, total: t6 - t0 }, start: t0, end: t6, order: near.ids.slice(0, 10).join() + '|' + lex.slice(0, 10).map((x) => x[0]).join() };
}
