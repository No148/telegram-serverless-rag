// Итерация 1. Реальный корпус рядом с искусственным: свои таблицы r1_*, своя активная версия.
// Порядок для версии: begin → part… → check → сверка обратным чтением → verified → text, vec → ready → activate.
// Тексты в журналы и ответы заполнения не попадают.
// Итерация 2: у версии с настоящими векторами вместо vec идут vpart… → vblock…, а ready сверяет их SHA-256.
import { db } from 'sdk';
import { KEY, READS, addPostings, saveLists, buildVectors, bm25, readVectors, nearest, fuse, question, table } from './hybrid.js';
import { tokenize } from './bm25.js';
import { now } from './clock.js';
import { QUERIES } from './real_queries.js';
import { declare, dropParts, partsState, questionsHash, readBack, sameVectors, saveBlock, savePart, saveQuestions, setupVectors, vectorsOf } from './real_vectors.js';

const SPACE = 'r1';
export const CFG = ['f32', 1024, 'blk'];
const refuse = (text) => { throw new Error(text); };
const integer = (x, name) => (Number.isSafeInteger(x) && x > 0 ? x : refuse(`${name}: нужно целое больше нуля`));

export async function setup() {
  await db.run('CREATE TABLE IF NOT EXISTS r1_versions (ver INTEGER PRIMARY KEY, corpus TEXT, chunks_sha TEXT, n INTEGER, parts INTEGER, status TEXT)');
  await db.run('CREATE TABLE IF NOT EXISTS r1_parts (ver INTEGER, part INTEGER, sha TEXT, first INTEGER, last INTEGER, PRIMARY KEY (ver, part)) WITHOUT ROWID');
  await db.run('CREATE TABLE IF NOT EXISTS r1_docs (id INTEGER PRIMARY KEY, ver INTEGER, num INTEGER, chunk_id TEXT, body TEXT)');
  await db.run('CREATE TABLE IF NOT EXISTS r1_lists (ver INTEGER, term TEXT, seg INTEGER, df INTEGER, list BLOB, PRIMARY KEY (ver, term, seg)) WITHOUT ROWID');
  await db.run('CREATE TABLE IF NOT EXISTS r1_meta (ver INTEGER PRIMARY KEY, n INTEGER, total INTEGER)');
  await db.run('CREATE TABLE IF NOT EXISTS r1_active (id INTEGER PRIMARY KEY, ver INTEGER)');
  await db.run(`CREATE TABLE IF NOT EXISTS ${table(CFG, SPACE)} (id INTEGER PRIMARY KEY, v BLOB)`);
  await setupVectors();
}

export const sha256 = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const version = async (ver) => (await db.values('SELECT ver, corpus, chunks_sha, n, parts, status FROM r1_versions WHERE ver = :v', { ':v': integer(ver, 'ver') }))
  .map(([v, corpus, chunksSha, n, parts, status]) => ({ ver: v, corpus, chunksSha, n, parts, status }))[0] ?? refuse(`версия ${ver} не начата`);
export const active = async () => (await db.values('SELECT ver FROM r1_active WHERE id = 1'))[0]?.[0] ?? null;

async function expect(ver, ...allowed) {
  const v = await version(ver);
  if (!allowed.includes(v.status)) refuse(`версия ${ver}: состояние ${v.status}, нужно ${allowed.join(' или ')}`);
  return v;
}
const setStatus = (ver, status) => db.run('UPDATE r1_versions SET status = :s WHERE ver = :v', { ':v': ver, ':s': status });

/** vectors: { model, field, n, sha } для настоящих векторов. Вид версии записывается один раз, при создании. */
export async function begin({ ver, corpus, chunksSha, n, parts, vectors = null }) {
  await setup();
  integer(ver, 'ver'); integer(n, 'n'); integer(parts, 'parts');
  if (n > 65535) refuse('номер фрагмента занимает 16 бит');
  // Описание векторов пишем раньше версии: при обрыве она не останется похожей на искусственную
  const [old] = await db.values('SELECT ver FROM r1_versions WHERE ver = :v', { ':v': ver });
  if (!old && vectors) await declare(ver, vectors, n);
  if (!sameVectors(await vectorsOf(ver), vectors)) refuse(`версия ${ver} создана с другими векторами`);
  await db.run("INSERT OR IGNORE INTO r1_versions VALUES (:v, :c, :s, :n, :p, 'loading')", { ':v': ver, ':c': corpus, ':s': chunksSha, ':n': n, ':p': parts });
  const v = await version(ver);
  if (v.corpus !== corpus || v.chunksSha !== chunksSha || v.n !== n || v.parts !== parts) refuse(`версия ${ver} уже занята другими данными`);
  return v;
}

/** docs: [[номер, chunk_id, текст], …]. Хеш считается от JSON.stringify(docs). */
export async function part({ ver, part: number, sha, docs }) {
  const v = await expect(ver, 'loading');
  if (integer(number, 'part') > v.parts || !docs?.length) refuse('неизвестная или пустая часть');
  if ((await sha256(JSON.stringify(docs))) !== sha) refuse(`часть ${number}: хеш не совпал`);
  docs.forEach(([num], i) => { if (integer(num, 'номер') !== docs[0][0] + i || num > v.n) refuse(`часть ${number}: номера идут не подряд`); });
  const saved = (await db.values('SELECT sha FROM r1_parts WHERE ver = :v AND part = :p', { ':v': ver, ':p': number }))[0];
  if (saved) return saved[0] === sha ? { repeat: true, rows: docs.length } : refuse(`часть ${number} уже загружена с другим содержимым`);
  const first = docs[0][0]; const last = docs.at(-1)[0];
  const clash = await db.values('SELECT part FROM r1_parts WHERE ver = :v AND first <= :l AND last >= :f', { ':v': ver, ':f': first, ':l': last });
  if (clash.length) refuse(`часть ${number} пересекается по номерам с частью ${clash[0][0]}`);
  // Запись о части идёт последней. При обрыве между вставками повтор перезапишет те же строки
  await db.run('INSERT OR REPLACE INTO r1_docs SELECT :v * 1000000 + (value ->> 0), :v, value ->> 0, value ->> 1, value ->> 2 FROM json_each(:j)', { ':v': ver, ':j': JSON.stringify(docs) });
  await db.run('INSERT INTO r1_parts VALUES (:v, :p, :s, :f, :l)', { ':v': ver, ':p': number, ':s': sha, ':f': first, ':l': last });
  return { repeat: false, rows: docs.length };
}

/** Полнота: все части на месте, номера 1…N без пропусков, chunk_id не повторяются. */
export async function check(ver) {
  const v = await version(ver);
  const [[parts]] = await db.values('SELECT count(*) FROM r1_parts WHERE ver = :v', { ':v': ver });
  const [[rows, min, max, ids]] = await db.values('SELECT count(*), min(num), max(num), count(DISTINCT chunk_id) FROM r1_docs WHERE ver = :v', { ':v': ver });
  return { complete: parts === v.parts && rows === v.n && min === 1 && max === v.n && ids === v.n, parts, rows, min, max, ids, status: v.status };
}
/** Содержимое части для сверки. Возвращает только хеш и число строк. */
export async function readHash({ ver, part: number }) {
  await version(ver);
  const p = (await db.values('SELECT first, last FROM r1_parts WHERE ver = :v AND part = :p', { ':v': ver, ':p': integer(number, 'part') }))[0] ?? refuse(`части ${number} нет`);
  const docs = await db.values('SELECT num, chunk_id, body FROM r1_docs WHERE ver = :v AND num BETWEEN :f AND :l ORDER BY num', { ':v': ver, ':f': p[0], ':l': p[1] });
  return { sha: await sha256(JSON.stringify(docs)), rows: docs.length };
}
/** hashes: хеши частей из локальной сборки по порядку. Каждую часть читаем из базы заново. */
export async function verify({ ver, hashes }) {
  const v = await expect(ver, 'loading', 'verified');
  if (!(await check(ver)).complete) refuse(`версия ${ver} неполная`);
  if (hashes.length !== v.parts) refuse('число хешей не совпало с числом частей');
  for (let i = 0; i < hashes.length; i++) if ((await readHash({ ver, part: i + 1 })).sha !== hashes[i]) refuse(`часть ${i + 1}: содержимое в базе отличается`);
  await setStatus(ver, 'verified');
  return { verified: true, parts: hashes.length };
}

export async function indexText(ver) {
  const v = await expect(ver, 'verified');
  const docs = await db.values('SELECT num, body FROM r1_docs WHERE ver = :v ORDER BY num', { ':v': ver });
  const post = new Map(); let total = 0;
  for (const [num, body] of docs) { const words = tokenize(body); total += words.length; addPostings(post, num, words); }
  await db.run('DELETE FROM r1_lists WHERE ver = :v', { ':v': ver });
  const bytes = await saveLists(post, ver, 0, SPACE);
  await db.run('INSERT OR REPLACE INTO r1_meta VALUES (:v, :n, :t)', { ':v': ver, ':n': docs.length, ':t': total });
  return { rows: docs.length, expected: v.n, terms: post.size, tokens: total, kb: Math.round(bytes / 1024) };
}
/** Векторы детерминированные, как в итерации 0. Модели не вызываем. В версию с настоящими векторами не пишем. */
export async function indexVectors(ver, n) {
  const v = await expect(ver, 'verified'); if (await vectorsOf(ver)) refuse(`версия ${ver}: нужны настоящие векторы, искусственные запрещены`); const from = n * 1024 + 1; if (from > v.n) return { skip: true };
  const to = Math.min(v.n, from + 1023);
  return { from, to, kb: Math.round((await buildVectors(ver, v.n, CFG, from, to, SPACE)) / 1024) };
}
async function expectVectors(ver, ...allowed) {
  const v = await expect(ver, ...allowed);
  return (await vectorsOf(ver)) ? v : refuse(`версия ${ver}: векторы искусственные, загрузка запрещена`);
}
export const vectorPart = async ({ ver, ...part }) => savePart(ver, (await expectVectors(ver, 'verified')).n, part);
export const vectorState = async (ver) => partsState(ver, (await expectVectors(ver, 'verified', 'ready')).n);
export const vectorBlock = async (ver, step) => saveBlock(ver, (await expectVectors(ver, 'verified')).n, step);
export async function questions({ ver, rows }) { await expectVectors(ver, 'verified', 'ready'); return saveQuestions(ver, rows); }
export async function questionsSha(ver) { await expectVectors(ver, 'verified', 'ready'); return questionsHash(ver); }

/** Для настоящих векторов нужно их описание: сверяем модель, число и хеш, прочитанный из рабочей таблицы. */
export async function ready(ver, vectors = null) {
  const v = await expect(ver, 'verified', 'ready'); const real = await vectorsOf(ver);
  if (!sameVectors(real, vectors)) refuse(`версия ${ver}: ожидались другие векторы`);
  const [meta] = await db.values('SELECT n FROM r1_meta WHERE ver = :v', { ':v': ver });
  const [[bytes]] = await db.values(`SELECT sum(length(v)) FROM ${table(CFG, SPACE)} WHERE id >= ${ver * KEY} AND id < ${(ver + 1) * KEY}`);
  if (meta?.[0] !== v.n || bytes !== v.n * CFG[1] * 4) refuse(`версия ${ver}: индекс неполный`);
  if (real && (await readBack(ver, v.n)).sha !== real.sha) refuse(`версия ${ver}: векторы в базе отличаются`);
  await setStatus(ver, 'ready');
  if (real) await dropParts(ver);
  return { ready: true, n: v.n, vectorBytes: bytes, ...(real && { model: real.model, sha: real.sha }) };
}
export async function activate(ver) {
  const v = await expect(ver, 'ready'); const previous = await active();
  await db.run('INSERT OR REPLACE INTO r1_active VALUES (1, :v)', { ':v': ver });
  return { ver, previous, n: v.n };
}
export async function versions() {
  return { active: await active(), versions: await db.values('SELECT s.ver, substr(s.corpus, 1, 12) AS corpus, s.n, s.parts, s.status, e.model FROM r1_versions s LEFT JOIN r1_vectors e ON e.ver = s.ver ORDER BY s.ver') };
}

/** Один гибридный запрос номер i в версии с искусственными векторами. Без ver версию один раз читаем из r1_active.
 *  Этапы те же, что в hybrid.js. Для настоящих векторов есть ask.js. */
export async function search({ i, ver, reads = READS }) {
  const t0 = await now();
  const [m] = await db.values(`SELECT ver, n, total, (SELECT model FROM r1_vectors e WHERE e.ver = r1_meta.ver) AS model FROM r1_meta WHERE ver = ${ver ? integer(ver, 'ver') : '(SELECT ver FROM r1_active WHERE id = 1)'}`);
  if (!m) refuse(ver ? `версии ${ver} нет` : 'активная версия не выбрана');
  if (m[3]) refuse(`в версии ${m[0]} настоящие векторы, этот замер рассчитан на искусственные`);
  const v = m[0]; const meta = { n: m[1], total: m[2] };
  const q = question(v, meta.n, i, CFG[0], CFG[1]); const words = QUERIES[i % QUERIES.length];
  const t1 = await now(); const lex = await bm25(v, words, meta, SPACE);
  const t2 = await now(); const parts = await readVectors(v, meta.n, CFG, reads, SPACE);
  const t3 = await now(); const near = nearest(parts, v, meta.n, CFG, q.v);
  const t4 = await now(); const top = fuse(lex, near.ids);
  const t5 = await now();
  // Номер и версию берём из полей строки, а не из ключа: так видна подмена при одинаковом тексте
  const docs = new Map((await db.values(`SELECT id, ver, num, body FROM r1_docs WHERE id IN (${top.map(([id]) => v * KEY + id).join(',')})`)).map(([id, dv, num, text]) => [id - v * KEY, { ver: dv, num, text }]));
  const found = top.map(([id, score]) => ({ id, score, ...docs.get(id) }));
  const t6 = await now();
  const right = lex.length > 0 && near.seen === meta.n && near.ids[0] === q.target && found.length === 5
    && found.every((f) => f.ver === v && f.num === f.id && f.text);
  return { ver: v, right, lex: lex.length, found, ms: { prep: t1 - t0, bm25: t2 - t1, read: t3 - t2, cos: t4 - t3, rrf: t5 - t4, docs: t6 - t5, total: t6 - t0 }, start: t0, end: t6 };
}
