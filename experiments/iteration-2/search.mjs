// Прогон одного метода по вопросам. Поиск берём со стенда и запускаем на локальной SQLite.
//   node search.mjs bm25|bge|qwen --dev <файл разметки> [--translation <файл>] [--out <папка>]
// Пишет results/<набор вопросов>/<метод>.jsonl: первой строкой параметры и хеши, дальше списки разделов без текстов.
import fs from 'node:fs';
import path from 'node:path';
import '../iteration-0/scripts/fake_sdk.mjs';
import { sqlite } from '../iteration-0/scripts/fake_sdk.mjs';
import { B, K1, tokenize } from '../iteration-0/tgcloud/lib/bm25.js';
import { EMBEDDERS } from '../iteration-0/tgcloud/lib/embed_request.js';
import { split } from '../iteration-0/scripts/real_import.mjs';
import { LOCAL, cached, loadCorpus } from './embed.mjs';
import { BUILD, CORPUS, HERE, args, isMain, loadChunks, loadQuestions, sha } from './data.mjs';
import { DEPTHS, SHOWN, evidence, groupSections, placesOf, sectionOf, sectionsAt } from './metrics.mjs';

const { BLOCK, KEY, READS, bm25, nearest, readVectors } = await import('../iteration-0/tgcloud/lib/hybrid.js');
const { CFG, begin, indexText, part, verify } = await import('../iteration-0/tgcloud/lib/real.js');
const SPACE = 'r1'; const VER = 1;
export const wordsOf = (question) => [...new Set(tokenize(question))];

/** Загружает сборку в локальную базу теми же функциями, что и на стенд, и строит текстовый индекс. */
export async function openCorpus(dir = BUILD) {
  const build = split(dir, 60000); const chunks = loadChunks(dir);
  await begin({ ver: VER, corpus: path.basename(dir), chunksSha: build.chunksSha, n: build.n, parts: build.parts.length });
  for (const { part: number, sha: hash, docs } of build.parts) await part({ ver: VER, part: number, sha: hash, docs });
  await verify({ ver: VER, hashes: build.parts.map((p) => p.sha) });
  await indexText(VER);
  const [n, total] = Object.values(sqlite.prepare('SELECT n, total FROM r1_meta WHERE ver = ?').get(VER));
  const sections = chunks.map((c) => { if (sectionOf(c.chunk_id) !== c.section_id) throw new Error(`раздел не совпал: ${c.chunk_id}`); return c.section_id; });
  return { n, meta: { n, total }, chunks, sectionByChunk: (num) => sections[num - 1] };
}
export function putVectors(vectors) {
  const insert = sqlite.prepare('INSERT OR REPLACE INTO r1_f32_1024_blk VALUES (?, ?)');
  for (let b = 0; b * BLOCK < vectors.length; b++) insert.run(VER * KEY + b, Buffer.concat(vectors.slice(b * BLOCK, (b + 1) * BLOCK).map((v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength))));
}
export const lexical = (corpus, question, limit) => bm25(VER, wordsOf(question), corpus.meta, SPACE, limit);
export async function dense(corpus, vector, limit) {
  const near = nearest(await readVectors(VER, corpus.n, CFG, READS, SPACE), VER, corpus.n, CFG, vector, limit);
  if (near.seen !== corpus.n) throw new Error(`просмотрено ${near.seen} векторов из ${corpus.n}`);
  return near.ids.map((id, i) => [id, near.scores[i]]);
}
/** full и short: выдача без ограничения и с глубиной стенда. Короткая обязана быть началом полной. */
export function record(q, full, short, sectionByChunk) {
  if (JSON.stringify(short) !== JSON.stringify(full.slice(0, DEPTHS[0]))) throw new Error(`${q.id}: выдача с глубиной ${DEPTHS[0]} отличается от начала полной`);
  const list = groupSections(full, sectionByChunk);
  return {
    id: q.id, chunks: full.length, sections: list.length,
    sectionsAt: Object.fromEntries(DEPTHS.map((d) => [d, sectionsAt(full, sectionByChunk, d)])),
    places: placesOf(list, evidence(q)), top: list.slice(0, SHOWN).map((x) => [x.section, x.score, x.chunk]),
  };
}
const CODE = ['../iteration-0/tgcloud/lib/hybrid.js', '../iteration-0/tgcloud/lib/bm25.js', '../iteration-0/tgcloud/lib/embed_request.js', 'metrics.mjs', 'search.mjs'];
/** Переводы строк не влияют: Git на Windows меняет их при выгрузке. */
export const codeSha = () => sha(CODE.map((f) => fs.readFileSync(path.join(HERE, f), 'utf8').replaceAll('\r\n', '\n')).join('\0'));

export async function run({ method, set, corpus, root = LOCAL }) {
  const head = { kind: 'run', method, questions: set.name, corpus: CORPUS, labels: set.labelsSha, translation: set.translationSha ?? null, code: codeSha() };
  let find;
  if (method === 'bm25') {
    Object.assign(head, { params: { k1: K1, b: B, words: 'unique' } });
    find = (q, limit) => lexical(corpus, q.question, limit);
  } else {
    if (!Object.hasOwn(EMBEDDERS, method)) throw new Error('метод: bm25, bge или qwen');
    const { info, vectors } = loadCorpus(root, method, corpus.n); putVectors(vectors);
    const asked = new Map(set.questions.map((q) => [q.id, cached(root, method, 'query', q.question)]));
    const m = EMBEDDERS[method];
    Object.assign(head, { params: { model: m.id, fields: m.fields, instruction: m.instruction, normalized: true, dim: info.dim }, vectors: info.sha256,
      questionVectors: sha(Buffer.concat([...asked.values()].map((v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength)))) });
    find = (q, limit) => dense(corpus, asked.get(q.id), limit);
  }
  const rows = [];
  for (const q of set.questions) rows.push(record(q, await find(q, Infinity), await find(q, undefined), corpus.sectionByChunk));
  return [head, ...rows].map((r) => JSON.stringify(r) + '\n').join('');
}

if (isMain(import.meta.url)) {
  const a = args(); const [method] = a._;
  const set = loadQuestions(a.dev, a.translation);
  const text = await run({ method, set, corpus: await openCorpus() });
  const dir = a.out ?? path.join(HERE, 'results', set.name); const file = path.join(dir, `${method}.jsonl`);
  const before = fs.existsSync(file) ? sha(fs.readFileSync(file)) : null;
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, text);
  console.log(JSON.stringify({ method, questions: set.name, sha256: sha(text), repeat: before === null ? 'первый прогон' : before === sha(text) ? 'совпал' : 'ОТЛИЧАЕТСЯ' }));
}
