// Код стенда с третьим списком на локальной SQLite: node test_stand.mjs. Без сети и ключей.
// С --dev <файл разметки> дополнительно прогоняет настоящую сборку и сверяет её с results/dev/rrf.jsonl.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { kv, state } from '../iteration-0/scripts/fake_sdk.mjs';
import { load, split, vectorSet } from '../iteration-0/scripts/real_import.mjs';
import { DIM, normalize } from '../iteration-0/tgcloud/lib/embed_request.js';
import { BUILD, CORPUS, args, loadChunks, loadQuestions, sha } from '../iteration-2/data.mjs';
import { readVectorSet } from '../iteration-2/embed.mjs';
import { compare } from '../iteration-2/stand_check.mjs';
import { compareHybrid, loadRrf } from './stand_check.mjs';
import { analyse, print, verdict } from './time_report.mjs';

registerHooks({ resolve: (name, ctx, next) => (name.endsWith('/secrets.js') ? { url: 'data:text/javascript,export const CLOUDFLARE_ACCOUNT_ID = "acc", CLOUDFLARE_API_TOKEN = "key";', format: 'module', shortCircuit: true } : next(name, ctx)) });
const R = '../iteration-0/tgcloud/';
const { default: admin } = await import(`${R}tasks/r1_admin.js`); const { default: task } = await import(`${R}tasks/r1_ask.js`);
const { default: realAsk } = await import(`${R}endpoints/realAsk.js`); const { default: versions } = await import(`${R}endpoints/realVersions.js`);
const { ask } = await import(`${R}lib/ask.js`);
kv.set('owner', 7); const owner = { initData: { user: { id: 7 } } };
const bytesOf = (v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength);

// Вымышленный корпус. Место в BM25 задаёт длина текста: слово одно, короткий фрагмент выше. Место в dense задаёт близость к оси вопроса
const docs = []; const words = (n) => Array.from({ length: n }, (_, i) => `filler${i}`).join(' ');
const add = (section, part, text, near = {}) => docs.push({ section, part, text, near });
for (let i = 1; i <= 10; i++) { add(`api:a${i}`, 0, `alpha a${i} ${words(i * 4)}`); add(`api:b${i}`, 0, `beta b${i} ${words(i * 4)}`); }
for (let i = 1; i <= 30; i++) add(`api:d${i}`, 0, `other d${i}`, { 0: 0.6 - i * 0.01, 1: 0.6 - i * 0.01 });
add('api:x', 0, `alpha x ${words(22)}`); add('api:x', 1, 'near x', { 0: 0.545 }); // шестой в обоих списках, фрагменты разные
add('api:y', 0, `beta y ${words(6)}`); add('api:y', 1, 'near y', { 1: 0.545 }); // второй в BM25, шестой в dense
const numberOf = (section, part) => docs.findIndex((d) => d.section === section && d.part === part) + 1;
const vec = (near, own) => { const v = Array(DIM).fill(0); let rest = 1; for (const [k, c] of Object.entries(near)) { v[k] = c; rest -= c * c; } if (own !== undefined) v[10 + own] = Math.sqrt(rest); return normalize(v); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'it3-stand-'));
const data = docs.map((d, i) => JSON.stringify({ chunk_id: `${d.section}:${d.part}:h${i}`, text: d.text }) + '\n').join(''); const manifest = JSON.stringify({ chunks_sha256: sha(data) });
const folder = path.join(tmp, sha(manifest)); fs.mkdirSync(folder); fs.writeFileSync(`${folder}/chunks.jsonl`, data); fs.writeFileSync(`${folder}/manifest.json`, manifest);
const build = split(folder, 20000); fs.rmSync(tmp, { recursive: true, force: true });
const raw = Buffer.concat(docs.map((d, i) => bytesOf(vec(d.near, i)))); const axis = [vec({ 0: 1 }), vec({ 1: 1 })];
const asked = [[1, 'q-1', 'alpha', bytesOf(axis[0])], [2, 'q-2', 'beta', bytesOf(axis[1])], [3, 'q-3', 'как найти?', bytesOf(axis[0])]];
await load({ corpus: 'c', ver: 3, build, call: admin, log: () => {}, vectors: vectorSet({ model: 'bge', field: 'text', n: docs.length, sha: sha(raw) }, raw, asked) });
await versions({ activate: 3 }, owner);
const place = (list, s) => list.findIndex((x) => x[0] === s) + 1; const bodyOf = (n) => docs[n - 1].text;

// Раздел за пределами обеих пятёрок становится первым и приходит со своим текстом. Места равны, поэтому фрагмент из dense
{
  const r = await realAsk({ i: 0, saved: true }, owner); assert.equal(r.right, true);
  assert.deepEqual([place(r.bm25, 'api:x'), place(r.dense, 'api:x')], [6, 6]); assert.equal(r.hybrid.filter((x) => x.bm25 && x.dense).length, 1);
  assert.deepEqual([r.hybrid[0].section, r.hybrid[0].chunk], ['api:x', numberOf('api:x', 1)]); assert.equal(r.texts.hybrid[0], 'near x');
  assert.ok(![...r.texts.bm25, ...r.texts.dense].includes('near x')); assert.deepEqual(r.texts.hybrid, r.hybrid.slice(0, 5).map((x) => bodyOf(x.chunk))); assert.equal(r.texts.hybrid.length, 5);
}
// Раздел выше в BM25: фрагмент для показа оттуда
{
  const r = await realAsk({ i: 1, saved: true }, owner); assert.deepEqual([place(r.bm25, 'api:y'), place(r.dense, 'api:y')], [2, 6]);
  assert.deepEqual([r.hybrid[0].section, r.hybrid[0].chunk], ['api:y', numberOf('api:y', 0)]); assert.equal(r.texts.hybrid[0], bodyOf(numberOf('api:y', 0)));
}
// Пустой BM25: порядок и тексты как у dense
{
  const r = await realAsk({ i: 2, saved: true }, owner); assert.equal(r.bm25.length, 0);
  assert.deepEqual(r.hybrid.map((x) => [x.section, x.chunk]), r.dense.map((x) => [x[0], x[2]])); assert.deepEqual(r.texts.hybrid, r.texts.dense);
}
// Задача для сверки отдаёт хеши вместо текстов
{
  const r = await task({ ver: 3, num: 1, saved: true }); assert.ok(!('texts' in r)); assert.ok(!JSON.stringify(r).includes('near x'));
  assert.deepEqual(r.textSha, r.hybrid.slice(0, 5).map((x) => sha(bodyOf(x.chunk))));
}
// Время: девять чисел, общее на восьмом месте, задержка модели видна на втором
// Опрос часов локально не уступает таймерам, поэтому ждём синхронно
state.fetch = async () => { const end = Date.now() + 60; while (Date.now() < end); return { status: 200, text: async () => JSON.stringify({ success: true, result: { data: [Array.from(axis[0])] } }) }; };
{
  const r = await realAsk({ i: 0 }, owner); const p = r.parts; assert.equal(r.embed, 'ok'); assert.equal(p.length, 9); assert.ok(p[1] >= 55, `${p}`);
  assert.equal(p[7], p.slice(0, 7).reduce((a, b) => a + b, 0) + p[8]); assert.equal(r.hybrid[0].section, 'api:x');
}
// Сбой и тайм-аут модели: гибрида нет, BM25 с текстами на месте
state.fetch = async () => ({ status: 500, text: async () => JSON.stringify({ success: false, errors: [{ message: 'busy' }] }) });
const failed = await realAsk({ i: 0 }, owner); state.fetch = () => new Promise(() => {}); const slow = await ask({ num: 1, deadline: 40 }); state.fetch = null;
for (const [r, embed] of [[failed, 'error'], [slow, 'timeout']]) {
  assert.deepEqual([r.embed, r.dense, r.hybrid, r.right, r.note, r.texts.hybrid], [embed, null, null, true, 'поиска по смыслу не было', []]);
  assert.equal(r.bm25.length, 11); assert.equal(r.texts.bm25[0], bodyOf(numberOf('api:a1', 0)));
}
assert.equal(failed.parts.length, 9); assert.equal(failed.parts[8], 0); assert.equal(failed.parts[7], failed.parts.slice(0, 7).reduce((a, b) => a + b, 0));
console.log('Третий список: порядок, тексты, сбои и время проверены');

// Отчёт о времени: состав слагаемых, прибавленное ожидание, пороги и потерянные запуски
{
  const parts = [5, 200, 6, 7, 20, 4, 8, 252, 2]; const line = (i, extra = {}) => { const { late = 0, right = 1, state: st = 'ok', p = parts } = extra; return [i, 0, p[7] + 110 + late, 1000, 1010 + p[7], 0, right, p, 9000, 3, st]; };
  const series = (parallel, rows, input = { saved: false }) => ({ info: { name: 'realAsk', title: `по ${parallel}`, parallel, input, count: 100, at: '' }, rows });
  const full = Array.from({ length: 100 }, (_, i) => line(i)); const one = series(1, full.with(50, line(50, { late: 40 })));
  const [a, b] = analyse([one, series(5, full)]);
  assert.equal(a.times['Гибрид без эмбеддинга'][0], 52); assert.equal(a.times['Dense без эмбеддинга'][0], 37); assert.equal(a.times['Цена гибрида'][0], 15); assert.equal(a.times['Гибрид вместе с эмбеддингом'][50], 292); assert.equal(a.plain, 52);
  assert.deepEqual([verdict([a, b], 'hybrid'), verdict([a, b], 'dense'), verdict([a], 'hybrid')], [true, true, null]); assert.match(print([a, b]), /Гибрид: пройдено\. Dense: пройдено/);
  const bad = (rows) => analyse([one, series(5, rows)])[1]; const fail = [99, 0, 5, 0, 0, '500', 0, 0, 0, 0];
  assert.deepEqual([bad(full.with(99, fail)).errorsOk, bad(full.with(99, fail).with(0, line(0, { right: 0 }))).errorsOk, bad(full.slice(0, 98)).errorsOk, bad(full.slice(0, 98)).lost], [true, false, false, 2]);
  const late = bad(full.map((r, i) => (i < 10 ? line(i, { late: 460 }) : r))); assert.deepEqual([late.hybrid.time, late.dense.time, late.plain], [false, true, 52]); assert.equal(verdict([a, late], 'hybrid'), false);
  const cut = bad(full.with(3, line(3, { state: 'timeout', p: [5, 1500, 6, 7, 0, 0, 0, 1518, 0] }))); assert.deepEqual([cut.model.timeout, cut.errors, cut.times['Гибрид без эмбеддинга'].length], [1, 0, 99]);
  assert.throws(() => analyse([series(1, [line(0, { p: parts.slice(0, 8) })])]), /без RRF/);
  console.log('Отчёт о времени: проверен');
}

const a = args();
if (a.dev) {
  const real = split(BUILD, 60000); const chunks = loadChunks(); const set = loadQuestions(a.dev); const text = (n) => chunks[n - 1].text;
  await load({ corpus: CORPUS, ver: 9, build: real, call: admin, log: () => {}, vectors: vectorSet(...readVectorSet('bge', CORPUS, real.n, a.dev)) });
  const rows = []; for (let num = 1; num <= set.questions.length; num++) rows.push({ num, ...(await task({ ver: 9, num, saved: true })) });
  const pairs = compare(set, 'bge', rows); const c = compareHybrid(set, loadRrf(set), rows, text);
  console.log(`Настоящий корпус через код стенда: пар списков совпало ${pairs.same} из ${pairs.total}, hybrid с текстами ${c.same} из ${c.total}`);
  assert.deepEqual([pairs.same, c.same, c.diffs], [pairs.total, c.total, []]);
  // Сверка замечает подмену текста, места и балла
  for (const change of [(r) => { r.textSha[0] = 'x'; }, (r) => { r.hybrid[1].score += 1e-6; }, (r) => { r.hybrid[2].chunk++; }]) { const copy = structuredClone(rows); change(copy[2]); assert.equal(compareHybrid(set, loadRrf(set), copy, text).same, c.total - 1); }
}
