// Итерация 1. Загружает сборку корпуса в неактивную версию на стенде, сверяет её обратным чтением и строит индекс.
//   node scripts/real_import.mjs <corpus_id> <версия> [байт в части] [сколько частей загрузить]
// С последним аргументом загружает только первые части и останавливается. Повторный запуск продолжает с того же места.
// В консоль и results/real-import.jsonl попадают только номера, хеши, размеры, счётчики и статус, без текстов.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokenize } from '../tgcloud/lib/bm25.js';

const sha = (x) => createHash('sha256').update(x).digest('hex');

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

/** call(args) выполняет tasks/r1_admin. log получает только безопасные поля. */
export async function load({ corpus, ver, build, call, log, only = Infinity }) {
  const step = async (action, args = {}, note = {}) => { const result = await call({ action, ver, ...args }); log({ action, ver, ...note, result }); return result; };
  const v = await step('begin', { corpus, chunksSha: build.chunksSha, n: build.n, parts: build.parts.length });
  if (v.status === 'ready') return step('check');
  if (v.status === 'loading') for (const { part, sha, bytes, docs } of build.parts.slice(0, only)) await step('part', { part, sha, docs }, { part, sha, bytes });
  const state = await step('check');
  if (!state.complete) return state;
  await step('verify', { hashes: build.parts.map((p) => p.sha) });
  await step('text');
  for (let n = 0; n * 1024 < build.n; n++) await step('vectors', { step: n });
  return step('ready');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.chdir(path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
  const { resolveToken } = await import('../node_modules/@tgcloud/cli/src/core/credentials.js');
  const { runFunction } = await import('../node_modules/@tgcloud/cli/src/api/endpoints.js');
  const [corpus, ver, limit = '60000', only] = process.argv.slice(2);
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
  await load({ corpus, ver: Number(ver), build: split(`../iteration-1/local/builds/${corpus}`, Number(limit)), call, log: (r) => write({ ...r, status: 'ok', platformMs: ms }), only: only ? Number(only) : undefined });
}
