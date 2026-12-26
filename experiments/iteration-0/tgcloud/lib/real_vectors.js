// Итерация 2. Настоящие векторы версии: описание, приём частями, сборка блоков, обратное чтение, вопросы для сверки.
// Есть строка в r1_vectors: векторы версии настоящие. Нет строки: искусственные. Состояния версии проверяет real.js.
import { db } from 'sdk';
import { BLOCK, KEY, READS, readVectors, table } from './hybrid.js';
import { DIM, EMBEDDERS } from './embed_request.js';

export const CFG = ['f32', DIM, 'blk'];
export const PART = 45000; // байт в части, в base64 ровно 60 000 знаков
const ROW = DIM * 4; const T = table(CFG, 'r1');
const refuse = (text) => { throw new Error(text); };
export const shaBytes = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
// atob на платформе нет, поэтому base64 разбираем сами. Лишние знаки и неполная четвёрка отклоняются
const CODE = new Uint8Array(128).fill(255); [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].forEach((c, i) => { CODE[c.charCodeAt(0)] = i; });
export function decode(text) {
  const pad = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0; const size = text.length - pad;
  if (text.length % 4) refuse('неверный base64');
  const out = new Uint8Array((text.length / 4) * 3 - pad); let at = 0; let bits = 0; let held = 0;
  for (let i = 0; i < size; i++) {
    const c = CODE[text.charCodeAt(i)] ?? 255; if (c === 255) refuse('неверный base64');
    bits = ((bits << 6) | c) & 0xffffff; held += 6;
    if (held >= 8) { held -= 8; out[at++] = (bits >> held) & 255; }
  }
  return out;
}

export async function setupVectors() {
  await db.run('CREATE TABLE IF NOT EXISTS r1_vectors (ver INTEGER PRIMARY KEY, model TEXT, field TEXT, n INTEGER, sha TEXT)');
  await db.run('CREATE TABLE IF NOT EXISTS r1_vparts (ver INTEGER, part INTEGER, sha TEXT, v BLOB, PRIMARY KEY (ver, part))');
  await db.run('CREATE TABLE IF NOT EXISTS r1_questions (ver INTEGER, num INTEGER, id TEXT, question TEXT, v BLOB, PRIMARY KEY (ver, num))');
}
/** Описание настоящих векторов версии или null. */
export const vectorsOf = async (ver) => (await db.values('SELECT model, field, n, sha FROM r1_vectors WHERE ver = :v', { ':v': ver })).map(([model, field, n, sha]) => ({ model, field, n, sha }))[0] ?? null;
export const sameVectors = (a, b) => (!a && !b) || (!!a && !!b && ['model', 'field', 'n', 'sha'].every((k) => a[k] === b[k]));

export async function declare(ver, { model, field, n, sha }, rows) {
  if (!Object.hasOwn(EMBEDDERS, model ?? '') || EMBEDDERS[model].fields.document !== field) refuse('неизвестная модель или поле запроса');
  if (n !== rows || !/^[0-9a-f]{64}$/.test(sha ?? '')) refuse('неверное число векторов или хеш');
  await db.run('INSERT OR IGNORE INTO r1_vectors VALUES (:v, :m, :f, :n, :s)', { ':v': ver, ':m': model, ':f': field, ':n': n, ':s': sha });
}
const partsIn = (n) => Math.ceil((n * ROW) / PART);
export async function savePart(ver, n, { part, sha, data }) {
  if (!Number.isInteger(part) || part < 1 || part > partsIn(n)) refuse('неизвестная часть векторов');
  const bytes = decode(data); const size = Math.min(PART, n * ROW - (part - 1) * PART);
  if (bytes.length !== size) refuse(`часть ${part}: ${bytes.length} байт, нужно ${size}`);
  if ((await shaBytes(bytes)) !== sha) refuse(`часть ${part}: хеш не совпал`);
  const [saved] = await db.values('SELECT sha FROM r1_vparts WHERE ver = :v AND part = :p', { ':v': ver, ':p': part });
  if (saved) return saved[0] === sha ? { repeat: true } : refuse(`часть ${part} уже загружена с другим содержимым`);
  await db.run('INSERT INTO r1_vparts VALUES (:v, :p, :s, :b)', { ':v': ver, ':p': part, ':s': sha, ':b': bytes });
  return { repeat: false };
}
/** Какие части уже приняты и сколько их нужно. */
export async function partsState(ver, n) {
  return { need: partsIn(n), have: (await db.values('SELECT part FROM r1_vparts WHERE ver = :v ORDER BY part', { ':v': ver })).map((r) => r[0]) };
}
/** Блок из 256 векторов. Части читаем по 12, чтобы ответ базы был меньше 1 МиБ. */
export async function saveBlock(ver, n, step) {
  const from = step * BLOCK * ROW; const to = Math.min(from + BLOCK * ROW, n * ROW); if (from >= to) return { skip: true };
  const out = new Uint8Array(to - from); const first = Math.floor(from / PART) + 1; const last = Math.ceil(to / PART); let filled = 0;
  for (let p = first; p <= last; p += 12) {
    for (const [part, v] of await db.values('SELECT part, v FROM r1_vparts WHERE ver = :v AND part BETWEEN :a AND :b ORDER BY part', { ':v': ver, ':a': p, ':b': Math.min(p + 11, last) })) {
      const at = (part - 1) * PART; const a = Math.max(from, at); const b = Math.min(to, at + v.length);
      out.set(v.subarray(a - at, b - at), a - from); filled += b - a;
    }
  }
  if (filled !== out.length) refuse(`блок ${step}: загружены не все части`);
  await db.run(`INSERT OR REPLACE INTO ${T} VALUES (:i, :v)`, { ':i': ver * KEY + step, ':v': out });
  return { bytes: out.length };
}
/** Хеш всех векторов, прочитанных из рабочей таблицы заново. */
export async function readBack(ver, n) {
  const blobs = (await readVectors(ver, n, CFG, READS, 'r1')).flat().map((r) => r[2]);
  const all = new Uint8Array(blobs.reduce((s, b) => s + b.length, 0)); let at = 0;
  for (const b of blobs) { all.set(b, at); at += b.length; }
  return { bytes: all.length, sha: await shaBytes(all) };
}
export const dropParts = (ver) => db.run('DELETE FROM r1_vparts WHERE ver = :v', { ':v': ver });

/** rows: [[номер, id, вопрос, вектор в base64], …]. Нужны для сверки и запасной серии. */
export async function saveQuestions(ver, rows) {
  for (const [num, id, question, data] of rows) {
    const v = decode(data); if (!Number.isInteger(num) || num < 1 || !id || !question || v.length !== ROW) refuse('неверный вопрос для сверки');
    await db.run('INSERT OR REPLACE INTO r1_questions VALUES (:v, :n, :i, :q, :b)', { ':v': ver, ':n': num, ':i': id, ':q': question, ':b': v });
  }
  return { saved: rows.length };
}
/** Хеш векторов вопросов подряд, тот же, что questionVectors в файле прогона. */
export async function questionsHash(ver) {
  const rows = await db.values('SELECT num, v FROM r1_questions WHERE ver = :v ORDER BY num', { ':v': ver });
  const all = new Uint8Array(rows.length * ROW); rows.forEach(([, v], i) => all.set(v, i * ROW));
  return { count: rows.length, sha: await shaBytes(all) };
}
