// Загрузка корпуса в новую версию: begin → part… → vpart… → index → vblock… → ready → activate.
// Готовой версия становится, только если тексты и векторы, заново прочитанные из базы, дали хеши локальной сборки.
// Запускается через scripts/import.mjs. Любой шаг можно повторить после обрыва связи.
import { db } from 'sdk';
import { BLOCK, DIM, KEY, readBlocks, sectionOf, tokenize } from './search.js';

export const PART = 45000; // байт векторов в части, в base64 ровно 60 000 знаков
const ROW = DIM * 4;
const refuse = (text) => { throw new Error(text); };
const hex = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
const hexText = (text) => hex(new TextEncoder().encode(text));

// atob на платформе нет, поэтому base64 разбираем сами
const CODE = new Uint8Array(128).fill(255); [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].forEach((c, i) => { CODE[c.charCodeAt(0)] = i; });
export function decode(text) {
  const pad = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0; if (text.length % 4) refuse('неверный base64');
  const out = new Uint8Array((text.length / 4) * 3 - pad); let at = 0; let bits = 0; let held = 0;
  for (let i = 0; i < text.length - pad; i++) {
    const c = CODE[text.charCodeAt(i)] ?? 255; if (c === 255) refuse('неверный base64');
    bits = ((bits << 6) | c) & 0xffffff; held += 6;
    if (held >= 8) { held -= 8; out[at++] = (bits >> held) & 255; }
  }
  return out;
}

async function setup() {
  for (const sql of [
    'versions (ver INTEGER PRIMARY KEY, corpus TEXT, sha TEXT, n INTEGER, parts INTEGER, vectors TEXT, total INTEGER, status TEXT)',
    'active (id INTEGER PRIMARY KEY, ver INTEGER)',
    'parts (ver INTEGER, part INTEGER, sha TEXT, first INTEGER, last INTEGER, PRIMARY KEY (ver, part))',
    'docs (id INTEGER PRIMARY KEY, ver INTEGER, num INTEGER, chunk_id TEXT, section TEXT, body TEXT)',
    'lists (ver INTEGER, term TEXT, df INTEGER, list BLOB, PRIMARY KEY (ver, term))',
    'vparts (ver INTEGER, part INTEGER, sha TEXT, v BLOB, PRIMARY KEY (ver, part))',
    'vectors (id INTEGER PRIMARY KEY, v BLOB)',
  ]) await db.run(`CREATE TABLE IF NOT EXISTS ${sql}`);
  await db.run('CREATE INDEX IF NOT EXISTS docs_section ON docs (ver, section)');
}
async function version(ver, ...allowed) {
  if (!Number.isSafeInteger(ver) || ver < 1) refuse('номер версии: нужно целое больше нуля');
  const [row] = await db.values('SELECT corpus, sha, n, parts, vectors, total, status FROM versions WHERE ver = :v', { ':v': ver });
  if (!row) refuse(`версия ${ver} не начата`);
  const [corpus, sha, n, parts, vectors, total, status] = row;
  if (allowed.length && !allowed.includes(status)) refuse(`версия ${ver}: состояние ${status}, нужно ${allowed.join(' или ')}`);
  return { ver, corpus, sha, n, parts, vectors, total, status };
}

/** corpus: идентификатор сборки. sha: хеш chunks.jsonl. vectors: хеш всех векторов подряд. */
async function begin({ ver, corpus, sha, n, parts, vectors }) {
  await setup();
  if (!(n > 0 && n <= 65535) || !(parts > 0) || ![corpus, sha, vectors].every((x) => /^[0-9a-f]{64}$/.test(x ?? ''))) refuse('неверное описание версии');
  await db.run("INSERT OR IGNORE INTO versions VALUES (:v, :c, :s, :n, :p, :x, 0, 'loading')", { ':v': ver, ':c': corpus, ':s': sha, ':n': n, ':p': parts, ':x': vectors });
  const v = await version(ver);
  if (v.corpus !== corpus || v.sha !== sha || v.n !== n || v.parts !== parts || v.vectors !== vectors) refuse(`версия ${ver} уже занята другими данными`);
  const known = async (table) => (await db.values(`SELECT part FROM ${table} WHERE ver = :v ORDER BY part`, { ':v': ver })).map((r) => r[0]);
  return { status: v.status, parts: await known('parts'), vparts: await known('vparts') };
}
/** docs: [[номер, chunk_id, текст], …]. Хеш считается от JSON.stringify(docs). */
async function part({ ver, part: number, sha, docs }) {
  const v = await version(ver, 'loading');
  if (!(number >= 1 && number <= v.parts) || !docs?.length) refuse('неизвестная или пустая часть');
  if ((await hexText(JSON.stringify(docs))) !== sha) refuse(`часть ${number}: хеш не совпал`);
  const first = docs[0][0]; docs.forEach(([num], i) => { if (num !== first + i || num < 1 || num > v.n) refuse(`часть ${number}: номера идут не подряд`); });
  const rows = docs.map(([num, id, body]) => [ver * KEY + num, ver, num, id, sectionOf(id), body]);
  // Запись о части идёт последней: после обрыва повтор перезапишет те же строки
  await db.run('INSERT OR REPLACE INTO docs SELECT value ->> 0, value ->> 1, value ->> 2, value ->> 3, value ->> 4, value ->> 5 FROM json_each(:j)', { ':j': JSON.stringify(rows) });
  await db.run('INSERT OR REPLACE INTO parts VALUES (:v, :p, :s, :f, :l)', { ':v': ver, ':p': number, ':s': sha, ':f': first, ':l': docs.at(-1)[0] });
  return { rows: docs.length };
}
async function vpart({ ver, part: number, sha, data }) {
  const v = await version(ver, 'loading'); const bytes = decode(data); const size = Math.min(PART, v.n * ROW - (number - 1) * PART);
  if (!(number >= 1) || bytes.length !== size) refuse(`часть векторов ${number}: ${bytes.length} байт, нужно ${size}`);
  if ((await hex(bytes)) !== sha) refuse(`часть векторов ${number}: хеш не совпал`);
  await db.run('INSERT OR REPLACE INTO vparts VALUES (:v, :p, :s, :b)', { ':v': ver, ':p': number, ':s': sha, ':b': bytes });
  return { bytes: bytes.length };
}
/** Списки слов для BM25: в числе номер фрагмента, частота слова и длина фрагмента. */
async function index({ ver }) {
  const v = await version(ver, 'loading'); const post = new Map(); let total = 0;
  const docs = await db.values('SELECT num, body FROM docs WHERE ver = :v ORDER BY num', { ':v': ver });
  if (docs.length !== v.n) refuse(`версия ${ver}: фрагментов ${docs.length}, нужно ${v.n}`);
  for (const [num, body] of docs) {
    const words = tokenize(body); const count = new Map(); total += words.length;
    if (words.length > 255) refuse(`фрагмент ${num}: ${words.length} слов, предел 255`);
    for (const w of words) count.set(w, (count.get(w) ?? 0) + 1);
    for (const [w, tf] of count) { if (!post.has(w)) post.set(w, []); post.get(w).push(((num << 16) | (tf << 8) | words.length) >>> 0); }
  }
  await db.run('DELETE FROM lists WHERE ver = :v', { ':v': ver }); const all = [...post];
  for (let i = 0; i < all.length; i += 400) {
    const params = {}; const values = all.slice(i, i + 400).map(([term, list], k) => { params[`:t${k}`] = term; params[`:l${k}`] = new Uint8Array(new Uint32Array(list).buffer); return `(${ver}, :t${k}, ${list.length}, :l${k})`; });
    await db.run(`INSERT INTO lists VALUES ${values.join(',')}`, params);
  }
  await db.run('UPDATE versions SET total = :t WHERE ver = :v', { ':v': ver, ':t': total });
  return { terms: post.size, tokens: total };
}
/** Собирает блок из 256 векторов. Части читаем по 12, чтобы ответ базы был меньше 1 МиБ. */
async function vblock({ ver, step }) {
  const { n } = await version(ver, 'loading'); const from = step * BLOCK * ROW; const to = Math.min(from + BLOCK * ROW, n * ROW);
  if (!(step >= 0) || from >= to) refuse(`неизвестный блок ${step}`);
  const out = new Uint8Array(to - from); const last = Math.ceil(to / PART); let filled = 0;
  for (let p = Math.floor(from / PART) + 1; p <= last; p += 12) {
    for (const [number, v] of await db.values('SELECT part, v FROM vparts WHERE ver = :v AND part BETWEEN :a AND :b', { ':v': ver, ':a': p, ':b': Math.min(p + 11, last) })) {
      const at = (number - 1) * PART; const a = Math.max(from, at); const b = Math.min(to, at + v.length);
      out.set(v.subarray(a - at, b - at), a - from); filled += b - a;
    }
  }
  if (filled !== out.length) refuse(`блок ${step}: загружены не все части`);
  await db.run('INSERT OR REPLACE INTO vectors VALUES (:i, :v)', { ':i': ver * KEY + step, ':v': out });
  return { bytes: out.length };
}
/** hashes: хеши частей текста из локальной сборки по порядку. */
async function ready({ ver, hashes }) {
  const v = await version(ver, 'loading', 'ready');
  if (hashes?.length !== v.parts || !v.total) refuse(`версия ${ver}: загружена не полностью`);
  const parts = await db.values('SELECT part, first, last FROM parts WHERE ver = :v ORDER BY part', { ':v': ver }); let next = 1;
  for (const [number, first, last] of parts) {
    const docs = await db.values('SELECT num, chunk_id, body FROM docs WHERE ver = :v AND num BETWEEN :f AND :l ORDER BY num', { ':v': ver, ':f': first, ':l': last });
    if (first !== next || (await hexText(JSON.stringify(docs))) !== hashes[number - 1]) refuse(`часть ${number}: содержимое в базе отличается`);
    next = last + 1;
  }
  if (next !== v.n + 1) refuse(`версия ${ver}: загружена не полностью`);
  const blocks = await readBlocks(v); const all = new Uint8Array(blocks.reduce((s, b) => s + b.length, 0)); let at = 0;
  for (const b of blocks) { all.set(b, at); at += b.length; }
  if ((await hex(all)) !== v.vectors) refuse(`версия ${ver}: векторы в базе отличаются`);
  await db.run("UPDATE versions SET status = 'ready' WHERE ver = :v", { ':v': ver }); await db.run('DELETE FROM vparts WHERE ver = :v', { ':v': ver });
  return { ready: true, n: v.n };
}
async function activate({ ver }) {
  await version(ver, 'ready'); await db.run('INSERT OR REPLACE INTO active VALUES (1, :v)', { ':v': ver });
  return { active: ver };
}
async function versions() {
  await setup();
  return { active: (await db.values('SELECT ver FROM active WHERE id = 1'))[0]?.[0] ?? null, versions: await db.values('SELECT ver, substr(corpus, 1, 8), n, status FROM versions ORDER BY ver') };
}
export const ACTIONS = { begin, part, vpart, index, vblock, ready, activate, versions };
