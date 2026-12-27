// Поиск по активной версии корпуса: dense основной, BM25 запасной, если нет вектора вопроса.
// Расчёт тот же, что на стенде (experiments/iteration-0/tgcloud/lib/hybrid.js), совпадение списков проверяет test/bot.mjs.
import { db } from 'sdk';
import { SECTIONS } from './context.js';

export const DIM = 1024; export const BLOCK = 256; // векторов в строке таблицы, вместе ровно 1 МиБ
export const KEY = 1e6;                            // id строки = версия * KEY + номер фрагмента или блока
const TOP = 50; const K1 = 1.2; const B = 0.75;

export const tokenize = (text) => text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
/** chunk_id = раздел:порядок:хеш, сам раздел тоже содержит двоеточие. */
export const sectionOf = (chunkId) => chunkId.split(':').slice(0, -2).join(':');

/** Версия, в которой ищем, или null. Готовность проверена при включении. */
export async function activeVersion() {
  const [row] = await db.values("SELECT v.ver, v.n, v.total FROM active a JOIN versions v ON v.ver = a.ver WHERE a.id = 1 AND v.status = 'ready'");
  return row ? { ver: row[0], n: row[1], total: row[2] } : null;
}

/** Версия, по которой искали раньше. null: её уже удалили. */
export async function versionOf(ver) {
  const [row] = await db.values("SELECT ver, n, total FROM versions WHERE ver = :v AND status = 'ready'", { ':v': ver });
  return row ? { ver: row[0], n: row[1], total: row[2] } : null;
}

const aligned = (bytes, Type) => (bytes.byteOffset % 4 ? new Type(bytes.slice().buffer) : new Type(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4));
/** Блоки векторов по порядку. Каждый читаем своим запросом: ответ базы ограничен. */
export async function readBlocks({ ver, n }) {
  const rows = await Promise.all(Array.from({ length: Math.ceil(n / BLOCK) }, (_, i) => db.values('SELECT v FROM vectors WHERE id = :i', { ':i': ver * KEY + i })));
  return rows.map(([row], i) => row?.[0] ?? (() => { throw new Error(`версия ${ver}: нет блока векторов ${i}`); })());
}
function dot(a, from, q) {
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
  for (let i = 0; i < DIM; i += 4) { const k = from + i; s0 += a[k] * q[i]; s1 += a[k + 1] * q[i + 1]; s2 += a[k + 2] * q[i + 2]; s3 += a[k + 3] * q[i + 3]; }
  return s0 + s1 + s2 + s3;
}
const rank = (scores) => scores.sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, TOP);

/** ranked: [[номер фрагмента, балл], …] по убыванию. Возвращает [[раздел, балл, номер лучшего фрагмента], …]. */
async function toSections(ver, ranked, limit) {
  if (!ranked.length) return [];
  const sections = new Map(await db.values(`SELECT num, section FROM docs WHERE id IN (${ranked.map(([num]) => ver * KEY + num).join(',')})`));
  const seen = new Set(); const out = [];
  for (const [num, score] of ranked) {
    const section = sections.get(num); if (!section) throw new Error(`версия ${ver}: нет фрагмента ${num}`);
    if (!seen.has(section)) { seen.add(section); out.push([section, score, num]); }
  }
  return out.slice(0, limit);
}
/** q: вектор вопроса единичной длины. */
export async function dense(version, q, limit = SECTIONS) {
  const scores = [];
  (await readBlocks(version)).forEach((bytes, i) => { const a = aligned(bytes, Float32Array); for (let j = 0; j * DIM < a.length; j++) scores.push([i * BLOCK + j + 1, dot(a, j * DIM, q)]); });
  if (scores.length !== version.n) throw new Error(`версия ${version.ver}: векторов ${scores.length}, нужно ${version.n}`);
  return toSections(version.ver, rank(scores), limit);
}
export async function lexical({ ver, n, total }, question, limit = SECTIONS) {
  const words = [...new Set(tokenize(question))]; if (!words.length) return [];
  const params = { ':v': ver }; words.forEach((w, i) => { params[`:t${i}`] = w; });
  // Порядок сложения влияет на последние разряды балла, поэтому он закреплён
  const rows = await db.values(`SELECT df, list FROM lists WHERE ver = :v AND term IN (${words.map((_, i) => `:t${i}`)}) ORDER BY term`, params);
  const score = new Map(); const average = total / n;
  for (const [df, list] of rows) {
    const idf = Math.max(Math.log((n - df + 0.5) / (df + 0.5)), 1e-6);
    for (const e of aligned(list, Uint32Array)) { const num = e >>> 16; const tf = (e >>> 8) & 255; score.set(num, (score.get(num) ?? 0) + idf * (tf * (K1 + 1)) / (tf + K1 * (1 - B + B * (e & 255) / average))); }
  }
  return toSections(ver, rank([...score]), limit);
}
/** Все фрагменты найденных разделов для buildContext. */
export async function chunksFor(ver, found) {
  const params = { ':v': ver }; found.forEach(([section], i) => { params[`:s${i}`] = section; }); const out = new Map();
  for (const [section, num, body] of await db.values(`SELECT section, num, body FROM docs WHERE ver = :v AND section IN (${found.map((_, i) => `:s${i}`)}) ORDER BY num`, params)) out.set(section, [...(out.get(section) ?? []), [num, body]]);
  return (section) => out.get(section) ?? [];
}
/** Тексты фрагментов по номерам. */
export async function textsOf(ver, nums) {
  return new Map(await db.values(`SELECT num, body FROM docs WHERE id IN (${nums.map((num) => ver * KEY + num).join(',')})`));
}
