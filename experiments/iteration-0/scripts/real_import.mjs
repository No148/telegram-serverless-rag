// Итерация 1. Загружает сборку корпуса в неактивную версию на стенде, сверяет её обратным чтением и строит индекс.
//   node scripts/real_import.mjs <corpus_id> <версия> [байт в части] [сколько частей загрузить]
//   node scripts/real_import.mjs <corpus_id> <версия> --vectors bge|qwen --dev <файл разметки>
// Второй вариант загружает настоящие векторы из experiments/iteration-2/local и векторы вопросов. Вид версии потом не меняется.
// С последним аргументом загружает только первые части и останавливается. Повторный запуск продолжает с того же места.
// В консоль и results/real-import.jsonl попадают только номера, хеши, размеры, счётчики и статус, без текстов.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokenize } from '../tgcloud/lib/bm25.js';

const sha = (x) => createHash('sha256').update(x).digest('hex');
const BLOCK = 256; const PART = 45000; // как в tgcloud/lib/real_vectors.js: другой размер части стенд отклонит

/** Номера 1…N идут в порядке сборки. Размер части ограничен байтами сериализованного JSON. */
export function split(dir, limit) {
  const raw = fs.readFileSync(`${dir}/manifest.json`);
  if (sha(raw) !== path.basename(dir)) throw new Error('манифест не соответствует идентификатору сборки');
  const manifest = JSON.parse(raw);
  const data = fs.readFileSync(`${dir}/chunks.jsonl`);
  if (sha(data) !== manifest.chunks_sha256) throw new Error('chunks.jsonl не соответствует манифесту');
  const docs = data.toString('utf8').trim().split('\n').map((l, i) => { const c = JSON.parse(l); return [i + 1, c.chunk_id, c.text]; });
  for (const [num, id, text] of docs) { const dl = tokenize(text).length; if (dl > 255) throw new Error(`фрагмент ${num} (${id}): ${dl} слов, предел 255`); }
  const parts = []; let size = 2;
  for (const d of docs) {
    const bytes = Buffer.byteLength(JSON.stringify(d)) + 1;
    if (bytes + 2 > limit) throw new Error(`фрагмент ${d[0]} больше предела части`);
    if (!parts.length || size + bytes > limit) { parts.push([]); size = 2; }
    parts.at(-1).push(d); size += bytes;
  }
  return { n: docs.length, chunksSha: manifest.chunks_sha256, parts: parts.map((docs, i) => { const json = JSON.stringify(docs); return { part: i + 1, sha: sha(json), bytes: Buffer.byteLength(json), docs }; }) };
}

/** data: векторы подряд, float32. questions: [[номер, id, вопрос, вектор], …]. */
export function vectorSet(info, data, questions) {
  const parts = []; for (let at = 0; at < data.length; at += PART) { const b = data.subarray(at, at + PART); parts.push({ part: parts.length + 1, sha: sha(b), data: Buffer.from(b).toString('base64') }); }
  return { info, parts, blocks: Math.ceil(info.n / BLOCK), questions: questions.map(([num, id, text, v]) => [num, id, text, Buffer.from(v).toString('base64')]), questionsSha: sha(Buffer.concat(questions.map((q) => q[3]))) };
}
async function loadVectors(step, { info, parts, blocks, questions, questionsSha }) {
  const { have } = await step('vstate'); const known = new Set(have);
  for (const p of parts) if (!known.has(p.part)) await step('vpart', p, { part: p.part, sha: p.sha });
  for (let n = 0; n < blocks; n++) await step('vblock', { step: n });
  for (let i = 0; i < questions.length; i += 10) await step('questions', { rows: questions.slice(i, i + 10) });
  if ((await step('questionsSha')).sha !== questionsSha) throw new Error('векторы вопросов в базе отличаются');
  return step('ready', { vectors: info });
}

/** call(args) выполняет tasks/r1_admin. log получает только безопасные поля. vectors из vectorSet, без них векторы искусственные. */
export async function load({ corpus, ver, build, call, log, only = Infinity, vectors }) {
  const step = async (action, args = {}, note = {}) => { const result = await call({ action, ver, ...args }); log({ action, ver, ...note, result }); return result; };
  const v = await step('begin', { corpus, chunksSha: build.chunksSha, n: build.n, parts: build.parts.length, ...(vectors && { vectors: vectors.info }) });
  if (v.status === 'ready') return step('check');
  if (v.status === 'loading') for (const { part, sha, bytes, docs } of build.parts.slice(0, only)) await step('part', { part, sha, docs }, { part, sha, bytes });
  const state = await step('check');
  if (!state.complete) return state;
  await step('verify', { hashes: build.parts.map((p) => p.sha) });
  await step('text');
  if (vectors) return loadVectors(step, vectors);
  for (let n = 0; n * 1024 < build.n; n++) await step('vectors', { step: n });
  return step('ready');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.chdir(path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
  const { resolveToken } = await import('../node_modules/@tgcloud/cli/src/core/credentials.js');
  const { runFunction } = await import('../node_modules/@tgcloud/cli/src/api/endpoints.js');
  const argv = process.argv.slice(2); const flag = (name) => { const i = argv.indexOf(`--${name}`); return i < 0 ? undefined : argv.splice(i, 2)[1]; };
  const model = flag('vectors'); const dev = flag('dev'); const [corpus, ver, limit = '60000', only] = argv;
  if (!/^[0-9a-f]{64}$/.test(corpus ?? '') || !(Number(ver) > 0)) throw new Error('нужны corpus_id и номер версии');
  const sources = {};
  for (const e of fs.readdirSync('tgcloud', { withFileTypes: true, recursive: true })) if (e.isFile() && e.name.endsWith('.js')) {
    const p = path.join(e.parentPath, e.name).replaceAll('\\', '/');
    sources[p.replace(/^tgcloud\//, '').replace(/\.js$/, '')] = fs.readFileSync(p, 'utf8');
  }
  const token = await resolveToken();
  const write = (rec) => { const line = JSON.stringify({ at: new Date().toISOString(), ...rec }); fs.appendFileSync('results/real-import.jsonl', line + '\n'); console.log(line); };
  let ms;
  const call = async (args) => {
    for (let attempt = 1; ; attempt++) try { const r = await runFunction(token, 'tasks/r1_admin', sources, args); ms = Math.round(r.time * 1e6) / 1000; return r.result; }
    catch (e) {
      write({ action: args.action, ver: args.ver, part: args.part, status: 'error', http: e.status, type: e.type, error: String(e.description || e.message).slice(0, 160) });
      // Повторяем только обрыв связи: загрузка той же части безопасна
      if (e.type === 'RATE_LIMITED' || e.status === 429 || (e.status && e.status !== 504) || attempt === 3) throw new Error(`остановлено на ${args.action}`);
    }
  };
  const build = split(`../iteration-1/local/builds/${corpus}`, Number(limit)); let vectors;
  if (model) {
    const { readVectorSet } = await import('../../iteration-2/embed.mjs');
    vectors = vectorSet(...readVectorSet(model, corpus, build.n, dev));
  }
  await load({ corpus, ver: Number(ver), build, vectors, call, log: (r) => write({ ...r, status: 'ok', platformMs: ms }), only: only ? Number(only) : undefined });
}
