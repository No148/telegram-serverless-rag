// Векторы фрагментов и вопросов из Cloudflare Workers AI с локальным кешем. Запрос собирает модуль стенда.
//   node embed.mjs probe bge|qwen                                  пробный вызов, в кеш не пишет
//   node embed.mjs chunks bge|qwen [--batch 32]                    все фрагменты корпуса
//   node embed.mjs questions bge|qwen --dev <файл> [--translation <файл>]
//   node embed.mjs verify bge|qwen                                 проверка порядка: по одному фрагменту из каждой пачки
// Прерванная загрузка продолжается с сохранённого места. Ключ берётся из secrets.js стенда и нигде не печатается.
import fs from 'node:fs';
import path from 'node:path';
import { DIM, EMBEDDERS, MAX_TEXTS, httpRequest, normalize, parseVectors } from '../iteration-0/tgcloud/lib/embed_request.js';
import { CORPUS, HERE, args, isMain, loadChunks, loadQuestions, sha } from './data.mjs';

export const LOCAL = path.join(HERE, 'local');
const BYTES = DIM * 4;
const dot = (a, b) => { let s = 0; for (let i = 0; i < DIM; i++) s += a[i] * b[i]; return s; };
const toBytes = (v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength);
const fromBytes = (b) => new Float32Array(new Uint8Array(b).buffer);

/** Ключ кеша: модель, поле запроса и хеш текста. Смена поля меняет ключ. */
export function cacheFile(root, model, kind, text) {
  const m = EMBEDDERS[model];
  return path.join(root, 'cache', model, `${sha(JSON.stringify([m.id, m.fields[kind], kind === 'query' ? m.instruction : null, sha(text)]))}.f32`);
}
function readCached(file) {
  if (!fs.existsSync(file)) return null;
  const b = fs.readFileSync(file); if (b.length !== BYTES) throw new Error(`повреждён кеш ${path.basename(file)}`);
  const v = fromBytes(b); if (!(Math.abs(dot(v, v) - 1) < 1e-5)) throw new Error(`повреждён кеш ${path.basename(file)}`);
  return v;
}
export function cached(root, model, kind, text) {
  return readCached(cacheFile(root, model, kind, text)) ?? (() => { throw new Error('вектора вопроса нет в кеше, сначала embed.mjs questions'); })();
}
const quota = (e) => /neurons|daily free allocation/i.test(e.message);
const transient = (e) => !quota(e) && (e.status === undefined || e.status === 408 || e.status === 429 || e.status >= 500);

/** send(model, kind, texts) возвращает { status, text }. До трёх попыток при временной ошибке. */
export async function callModel(send, model, kind, texts, pause = 2000) {
  for (let attempt = 1; ; attempt++) {
    try { const r = await send(model, kind, texts); return parseVectors(r.status, r.text, texts.length); } catch (e) {
      if (quota(e)) throw new Error(`исчерпан дневной лимит, продолжить после 00:00 UTC. ${e.message}`);
      if (!transient(e) || attempt === 3) throw e;
      await new Promise((r) => setTimeout(r, pause * attempt));
    }
  }
}
/** Возвращает векторы в порядке texts. Сохраняет каждую пачку сразу после проверки ответа. */
export async function vectorsFor({ root = LOCAL, model, kind, texts, send, batch = MAX_TEXTS, pause, log = () => {} }) {
  if (!Number.isInteger(batch) || batch < 1 || batch > MAX_TEXTS) throw new Error(`пачка от 1 до ${MAX_TEXTS}`);
  const missing = [...new Set(texts)].filter((t) => !readCached(cacheFile(root, model, kind, t))); let calls = 0;
  fs.mkdirSync(path.join(root, 'cache', model), { recursive: true });
  for (let i = 0; i < missing.length; i += batch) {
    const part = missing.slice(i, i + batch); const t0 = performance.now();
    const vectors = (await callModel(send, model, kind, part, pause)).map(normalize); calls++;
    part.forEach((t, k) => { const f = cacheFile(root, model, kind, t); fs.writeFileSync(`${f}.tmp`, toBytes(vectors[k])); fs.renameSync(`${f}.tmp`, f); });
    log({ done: Math.min(i + batch, missing.length), of: missing.length, ms: Math.round(performance.now() - t0) });
  }
  return { vectors: texts.map((t) => readCached(cacheFile(root, model, kind, t))), calls };
}

const files = (root, model) => ['f32', 'json'].map((e) => path.join(root, 'vectors', model, `${CORPUS}.${e}`));
export function saveCorpus(root, model, vectors) {
  const m = EMBEDDERS[model]; const data = Buffer.concat(vectors.map(toBytes)); const [bin, meta] = files(root, model);
  const info = { model: m.id, field: m.fields.document, instruction: null, corpus: CORPUS, count: vectors.length, dim: DIM, normalized: true, sha256: sha(data) };
  if (fs.existsSync(meta)) { const old = JSON.parse(fs.readFileSync(meta)); if (old.sha256 === info.sha256) return old; }
  fs.mkdirSync(path.dirname(bin), { recursive: true }); fs.writeFileSync(bin, data);
  const saved = { ...info, date: new Date().toISOString() }; fs.writeFileSync(meta, JSON.stringify(saved, null, 1) + '\n');
  return saved;
}
export function loadCorpus(root, model, count) {
  const [bin, meta] = files(root, model); const data = fs.readFileSync(bin); const info = JSON.parse(fs.readFileSync(meta));
  if (info.sha256 !== sha(data) || info.model !== EMBEDDERS[model].id || info.corpus !== CORPUS || info.count !== count || data.length !== count * BYTES) throw new Error('векторы не соответствуют манифесту');
  const vectors = Array.from({ length: count }, (_, i) => fromBytes(data.subarray(i * BYTES, (i + 1) * BYTES)));
  vectors.forEach((v, i) => { if (!(Math.abs(dot(v, v) - 1) < 1e-5)) throw new Error(`вектор ${i + 1} повреждён`); });
  return { info, vectors, data };
}
/** Всё, что нужно для загрузки на стенд: описание векторов, сами векторы, вопросы с векторами. */
export function readVectorSet(model, corpus, count, dev, root = LOCAL) {
  if (corpus !== CORPUS) throw new Error('векторы посчитаны для другой сборки');
  const { info, data } = loadCorpus(root, model, count);
  return [{ model, field: info.field, n: info.count, sha: info.sha256 }, data, loadQuestions(dev).questions.map((q, i) => [i + 1, q.id, q.question, toBytes(cached(root, model, 'query', q.question))])];
}
/** Берёт из каждой пачки один фрагмент, отправляет отдельно и ищет ближайший сохранённый вектор. */
export async function verifyOrder({ model, texts, vectors, send, batch = MAX_TEXTS, pause }) {
  const rows = [];
  for (let b = 0; b * batch < texts.length; b++) {
    const i = Math.min(b * batch + (b * 7) % batch, texts.length - 1);
    const v = normalize((await callModel(send, model, 'document', [texts[i]], pause))[0]);
    const own = dot(v, vectors[i]); let best = 0; vectors.forEach((x, k) => { if (dot(v, x) > dot(v, vectors[best])) best = k; });
    rows.push({ chunk: i + 1, cos: own, nearest: best + 1, ok: own >= 0.999 && (best === i || texts[best] === texts[i]) });
  }
  return rows;
}

if (isMain(import.meta.url)) {
  const a = args(); const [command, model] = a._;
  if (!Object.hasOwn(EMBEDDERS, model ?? '')) throw new Error(`модель: ${Object.keys(EMBEDDERS).join(' или ')}`);
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = await import('../iteration-0/tgcloud/lib/secrets.js');
  const post = async ({ url, options }) => { const r = await fetch(url, { ...options, signal: AbortSignal.timeout(60000) }); return { status: r.status, text: await r.text() }; };
  const send = (m, kind, texts) => post(httpRequest(m, kind, texts, { account, token }));
  const batch = a.batch ? Number(a.batch) : MAX_TEXTS; const log = (r) => console.log(JSON.stringify({ model, ...r }));
  if (command === 'probe') {
    const docs = loadChunks().slice(0, 2).map((c) => c.text); const questions = ['How do I set a webhook?', 'Как отправить фото?'];
    const d = await callModel(send, model, 'document', docs); const q = await callModel(send, model, 'query', questions);
    log({ documents: d.length, queries: q.length, dim: q[0].length });
    if (model === 'qwen') { // без инструкции вектор вопроса должен быть другим
      const req = httpRequest(model, 'query', questions, { account, token }); req.options.body = JSON.stringify({ text: questions });
      const r = await post(req); const plain = parseVectors(r.status, r.text, 2);
      const cos = plain.map((p, i) => dot(normalize(p), normalize(q[i]))); log({ queriesVsText: cos });
      if (cos.some((c) => c > 0.999)) throw new Error('queries и text дали одинаковые векторы: инструкция не применилась');
    }
  } else if (command === 'chunks') {
    const texts = loadChunks().map((c) => c.text);
    const { vectors, calls } = await vectorsFor({ model, kind: 'document', texts, send, batch, log });
    log({ calls, ...saveCorpus(LOCAL, model, vectors) });
  } else if (command === 'questions') {
    const { questions, name } = loadQuestions(a.dev, a.translation);
    const { vectors, calls } = await vectorsFor({ model, kind: 'query', texts: questions.map((q) => q.question), send, batch, log });
    log({ questions: name, count: vectors.length, calls });
  } else if (command === 'verify') {
    const texts = loadChunks().map((c) => c.text); const { vectors } = loadCorpus(LOCAL, model, texts.length);
    const rows = await verifyOrder({ model, texts, vectors, send, batch }); const bad = rows.filter((r) => !r.ok);
    log({ checked: rows.length, minCos: Math.min(...rows.map((r) => r.cos)), bad }); if (bad.length) process.exitCode = 1;
  } else throw new Error('команда: probe, chunks, questions или verify');
}
