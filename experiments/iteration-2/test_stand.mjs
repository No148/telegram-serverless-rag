// Проверяет на локальной SQLite режим настоящих векторов и поиск по вопросу: node test_stand.mjs. Без сети и ключей.
// С аргументами --dev <файл разметки> [--model bge] дополнительно прогоняет настоящую сборку и сверяет её с results.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { kv, sqlite, state } from '../iteration-0/scripts/fake_sdk.mjs';
import { load, split, vectorSet } from '../iteration-0/scripts/real_import.mjs';
import { DIM, normalize } from '../iteration-0/tgcloud/lib/embed_request.js';
import { sectionOf as standSection, toSections } from '../iteration-0/tgcloud/lib/sections.js';
import { readVectorSet } from './embed.mjs';
import { BUILD, CORPUS, HERE, args, loadQuestions, sha } from './data.mjs';
import { groupSections, sectionOf } from './metrics.mjs';
import { compare } from './stand_check.mjs';

registerHooks({ resolve: (name, ctx, next) => (name.endsWith('/secrets.js') ? { url: 'data:text/javascript,export const CLOUDFLARE_ACCOUNT_ID = "acc", CLOUDFLARE_API_TOKEN = "key";', format: 'module', shortCircuit: true } : next(name, ctx)) });
const R = '../iteration-0/tgcloud/';
const { default: admin } = await import(`${R}tasks/r1_admin.js`); const { default: task } = await import(`${R}tasks/r1_ask.js`);
const { default: realAsk } = await import(`${R}endpoints/realAsk.js`); const { default: realSearch } = await import(`${R}endpoints/realSearch.js`); const { default: versions } = await import(`${R}endpoints/realVersions.js`);
const { ask } = await import(`${R}lib/ask.js`); const { PART, decode } = await import(`${R}lib/real_vectors.js`);
// На платформе нет этих функций, поэтому и здесь код стенда обходится без них
for (const name of ['atob', 'btoa', 'Buffer', 'setTimeout']) if (Object.hasOwn(globalThis, name)) for (const f of ['lib/real_vectors.js', 'lib/ask.js', 'lib/sections.js', 'lib/embed_request.js', 'lib/real.js']) assert.ok(!new RegExp(`\\b${name}\\(|\\b${name}\\.`).test(fs.readFileSync(path.join(HERE, R, f), 'utf8')), `${f}: ${name}`);
kv.set('owner', 7); const owner = { initData: { user: { id: 7 } } };
const bytesOf = (v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength); const clone = (x) => structuredClone(x);
const one = (sql, ...p) => Object.values(sqlite.prepare(sql).get(...p))[0];

// Две реализации списка разделов дают одно и то же
let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
for (let k = 0; k < 200; k++) {
  const ranked = Array.from({ length: Math.floor(rnd() * 60) }, (_, i) => [i + 1, 1 - i / 100]); const ids = ranked.map(() => `api:s${Math.floor(rnd() * 25)}:0:h`);
  assert.deepEqual(toSections(ranked, (n) => standSection(ids[n - 1])), groupSections(ranked, (n) => sectionOf(ids[n - 1])).slice(0, 20).map((x) => [x.section, x.score, x.chunk]));
}

for (let k = 0; k < 300; k++) { const b = Buffer.from(Array.from({ length: k }, () => Math.floor(rnd() * 256))); assert.deepEqual(Buffer.from(decode(b.toString('base64'))), b); }
for (const x of ['A', 'AAA', 'AA A', 'AA=A', 'AAAя']) assert.throws(() => decode(x), /base64/);

// Вымышленный корпус: 600 фрагментов, три блока, последние блок и часть неполные
const n = 600; const vec = (i) => normalize(Array.from({ length: DIM }, (_, k) => Math.sin(i * 1.7 + k * (1 + i / 50)) + (k === i ? 9 : 0)));
const chunks = Array.from({ length: n }, (_, i) => ({ chunk_id: `api:s${i >> 1}:${i & 1}:h${i}`, text: `Section ${i} send photo word${i}` }));
const dir = path.join(HERE, 'local/test-build'); fs.rmSync(dir, { recursive: true, force: true });
const data = chunks.map((c) => JSON.stringify(c) + '\n').join(''); const manifest = JSON.stringify({ chunks_sha256: sha(data) }); const folder = path.join(dir, sha(manifest));
fs.mkdirSync(folder, { recursive: true }); fs.writeFileSync(`${folder}/chunks.jsonl`, data); fs.writeFileSync(`${folder}/manifest.json`, manifest);
const build = split(folder, 20000); fs.rmSync(dir, { recursive: true, force: true });
const raw = Buffer.concat(Array.from({ length: n }, (_, i) => bytesOf(vec(i)))); const info = { model: 'bge', field: 'text', n, sha: sha(raw) };
const asked = Array.from({ length: 20 }, (_, i) => [i + 1, `q-${i + 1}`, `find word${i * 30} photo`, bytesOf(vec(i * 30))]);
const good = vectorSet(info, raw, asked); const quiet = () => {};
const run = (ver, vectors, call = admin) => load({ corpus: 'c', ver, build, call, log: quiet, vectors });
/** Загрузка, остановленная перед указанным действием. */
const until = async (ver, vectors, stop) => { await assert.rejects(run(ver, vectors, async (a) => { if (a.action === stop) throw new Error('стоп'); return admin(a); }), /стоп/); };
/** Версия не готова и включить её нельзя. */
const closed = async (ver, reason, vectors = info) => {
  await assert.rejects(admin({ action: 'ready', ver, vectors }), reason);
  assert.notEqual(one('SELECT status FROM r1_versions WHERE ver = ?', ver), 'ready');
  await assert.rejects(versions({ activate: ver }, owner), (e) => e.parameters.code === 'NOT_READY');
};

// Без векторов
await until(3, good, 'vstate'); await closed(3, /индекс неполный/);
// Старая команда без описания векторов не создаёт искусственные и не завершает версию
await assert.rejects(run(3), /другими векторами/); await assert.rejects(admin({ action: 'vectors', ver: 3 }), /искусственные запрещены/);
await assert.rejects(admin({ action: 'ready', ver: 3 }), /другие векторы/); await closed(3, /индекс неполный/);
// Часть векторов: блок не собирается, а с двумя блоками из трёх версия закрыта
for (const p of good.parts.slice(0, -1)) await admin({ action: 'vpart', ver: 3, ...p });
await admin({ action: 'vblock', ver: 3, step: 0 }); await admin({ action: 'vblock', ver: 3, step: 1 });
await assert.rejects(admin({ action: 'vblock', ver: 3, step: 2 }), /не все части/); await closed(3, /индекс неполный/);
// Повтор части безопасен, другое содержимое, неверный хеш, размер и номер отклоняются
const [p1] = good.parts; assert.equal((await admin({ action: 'vpart', ver: 3, ...p1 })).repeat, true); assert.equal(Buffer.from(p1.data, 'base64').length, PART);
const changed = Buffer.from(p1.data, 'base64'); changed[7] ^= 1;
await assert.rejects(admin({ action: 'vpart', ver: 3, part: 1, sha: sha(changed), data: changed.toString('base64') }), /другим содержимым/);
await assert.rejects(admin({ action: 'vpart', ver: 3, part: 1, sha: p1.sha, data: changed.toString('base64') }), /хеш не совпал/);
await assert.rejects(admin({ action: 'vpart', ver: 3, part: 1, sha: p1.sha, data: p1.data.slice(4) }), /байт, нужно/);
await assert.rejects(admin({ action: 'vpart', ver: 3, ...p1, part: good.parts.length + 1 }), /неизвестная часть/);
// Другая модель: её нельзя подставить ни при завершении, ни при повторном создании
const qwen = { ...info, model: 'qwen', field: 'documents' };
await closed(3, /другие векторы/, qwen); await assert.rejects(run(3, { ...good, info: qwen }), /другими векторами/);
await assert.rejects(run(4, { ...good, info: { ...info, model: 'gemma' } }), /неизвестная модель/); await assert.rejects(run(4, { ...good, info: { ...info, field: 'queries' } }), /неизвестная модель/);
assert.equal(one('SELECT count(*) FROM r1_versions WHERE ver = 4'), 0);
// Продолжение с места остановки: отправляется одна недостающая часть
let sent = 0; assert.equal((await run(3, good, (a) => { sent += a.action === 'vpart'; return admin(a); })).sha, info.sha); assert.equal(sent, 1);
assert.equal(one('SELECT count(*) FROM r1_vparts WHERE ver = 3'), 0); assert.equal((await run(3, good)).status, 'ready');

// Искусственные векторы того же размера и один изменённый байт
await run(1); await until(5, good, 'ready');
sqlite.exec('UPDATE r1_f32_1024_blk SET v = (SELECT a.v FROM r1_f32_1024_blk a WHERE a.id = r1_f32_1024_blk.id - 4000000) WHERE id BETWEEN 5000000 AND 5000002');
assert.equal(one('SELECT sum(length(v)) FROM r1_f32_1024_blk WHERE id BETWEEN 5000000 AND 5000002'), n * DIM * 4); await closed(5, /в базе отличаются/);
for (let s = 0; s < 3; s++) await admin({ action: 'vblock', ver: 5, step: s });
const blob = Buffer.from(one('SELECT v FROM r1_f32_1024_blk WHERE id = 5000002')); blob[blob.length - 1] ^= 1; sqlite.prepare('UPDATE r1_f32_1024_blk SET v = ? WHERE id = 5000002').run(blob); await closed(5, /в базе отличаются/);
await admin({ action: 'vblock', ver: 5, step: 2 }); assert.equal((await admin({ action: 'ready', ver: 5, vectors: info })).ready, true);
// Вид готовой искусственной версии не меняется, обрыв при создании не делает настоящую похожей на искусственную
await assert.rejects(run(1, good), /другими векторами/); await assert.rejects(admin({ action: 'vpart', ver: 1, ...p1 }), /состояние ready/); assert.equal(one('SELECT count(*) FROM r1_vectors WHERE ver = 1'), 0);
state.failOn = 'INTO r1_versions'; await assert.rejects(run(6, good), /обрыв/); await assert.rejects(run(6), /другими векторами/);
console.log('Загрузка векторов: неправильные версии закрыты, правильная включается');

// Поиск по вопросу
const reply = (v, status = 200) => async () => ({ status, text: async () => JSON.stringify(status === 200 ? { success: true, result: { data: [Array.from(v)] } } : { success: false, errors: [{ message: 'busy' }] }) });
const code = (c) => (e) => e.parameters?.code === c;
await assert.rejects(realAsk({ i: 0 }, {}), code('NO_USER')); await assert.rejects(realAsk({ i: 0 }, { initData: { user: { id: 8 } } }), code('OWNER_ONLY')); await assert.rejects(realAsk({ i: 0 }, owner), code('NO_VERSION'));
await versions({ activate: 1 }, owner); await assert.rejects(realAsk({ i: 0 }, owner), code('WRONG_KIND')); assert.equal((await realSearch({ i: 0 }, owner)).ver, 1);
await assert.rejects(realAsk({ i: 0, ver: 6 }, owner), code('NO_VERSION'));
const shown = await versions({ activate: 3 }, owner); assert.deepEqual(shown.versions.map((v) => [v[0], v[5]]), [[1, null], [3, 'bge'], [5, 'bge']]); await assert.rejects(realSearch({ i: 0 }, owner), code('WRONG_KIND'));
for (let i = 0; i < 40; i++) {
  const k = i % 20; const r = await realAsk({ i, saved: true }, owner);
  assert.deepEqual([r.ver, r.model, r.embed, r.right, r.dense[0][2], r.bm25[0][2]], [3, 'bge', 'saved', true, k * 30 + 1, k * 30 + 1]); assert.equal(r.texts.dense[0], chunks[k * 30].text); assert.equal(r.parts.length, 9);
}
let body; state.fetch = async (url, options) => { body = options.body; return reply(vec(30))(); };
const live = await realAsk({ i: 1 }, owner); assert.equal(live.embed, 'ok'); assert.equal(body, '{"text":["find word30 photo"]}');
assert.deepEqual(live.dense, (await realAsk({ i: 1, saved: true }, owner)).dense); assert.equal((await realAsk({ question: 'как найти?' }, owner)).bm25.length, 0);
// Сбой модели: список BM25 есть, поиска по смыслу нет
state.fetch = reply(null, 500); const bad = await realAsk({ i: 1 }, owner); assert.deepEqual([bad.embed, bad.dense, bad.right, bad.note], ['error', null, true, 'поиска по смыслу не было']); assert.equal(bad.bm25[0][2], 31);
state.fetch = () => new Promise(() => {}); const slow = await ask({ num: 2, deadline: 40 }); assert.equal(slow.embed, 'timeout'); assert.equal(slow.dense, null); assert.ok(slow.ms.embed >= 40 && slow.ms.total >= 40 && slow.bm25.length);
state.fetch = null; assert.ok(!('texts' in await task({ ver: 3, num: 1, saved: true })));
// Строка чужой версии с тем же текстом видна
sqlite.exec('UPDATE r1_docs SET ver = 1 WHERE id = 3000001'); assert.equal((await realAsk({ i: 0, saved: true }, owner)).right, false);
console.log('Поиск по вопросу: доступ, оба списка, сбой и тайм-аут модели проверены');

const a = args();
if (a.dev) {
  const model = a.model ?? 'bge'; const real = split(BUILD, 60000);
  await load({ corpus: CORPUS, ver: 9, build: real, call: admin, log: quiet, vectors: vectorSet(...readVectorSet(model, CORPUS, real.n, a.dev)) });
  const set = loadQuestions(a.dev); const rows = [];
  for (let num = 1; num <= set.questions.length; num++) rows.push({ num, ...(await task({ ver: 9, num, saved: true })) });
  const c = compare(set, model, rows); console.log(`Настоящий корпус через код стенда: совпало ${c.same} из ${c.total}`); assert.equal(c.same, c.total);
}
