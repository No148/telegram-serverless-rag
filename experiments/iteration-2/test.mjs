// Проверки на вымышленных данных: node test.mjs. Без сети, ключей, корпуса и настоящих вопросов.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { sqlite, state } from '../iteration-0/scripts/fake_sdk.mjs';
import { DIM, embedRequest, httpRequest, normalize, parseVectors } from '../iteration-0/tgcloud/lib/embed_request.js';
import { HERE, guard, isMain, loadQuestions, sha } from './data.mjs';
import { cacheFile, cached, callModel, loadCorpus, saveCorpus, vectorsFor, verifyOrder } from './embed.mjs';
import { chooseModel, evidence, groupSections, overlap, placesOf, scoreQuestion, sectionOf, sectionsAt, summarize } from './metrics.mjs';
import { parseRun, report } from './report.mjs';
import { analyse, print } from './time_report.mjs';

// Настоящий ключ в проверках не нужен и не читается
registerHooks({ resolve: (name, ctx, next) => (name.endsWith('/secrets.js') ? { url: 'data:text/javascript,export const CLOUDFLARE_ACCOUNT_ID = "acc", CLOUDFLARE_API_TOKEN = "key";', format: 'module', shortCircuit: true } : next(name, ctx)) });
const { nearest, KEY, BLOCK } = await import('../iteration-0/tgcloud/lib/hybrid.js');
const { embedKind } = await import('../iteration-0/tgcloud/lib/embed.js');
const { openCorpus, lexical, dense, putVectors, record, wordsOf } = await import('./search.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'it2-'));
const near = (a, b, eps = 1e-12) => assert.ok(Math.abs(a - b) < eps, `${a} и ${b}`);

// Вопросы: каждый факт задан списком разделов
const ask = (id, facts, extra = {}) => ({ id, lang: 'en', type: 'exact', action: facts.length ? 'answer' : 'refuse', facts: facts.map((s) => ({ evidence: s.map((x) => ({ section_id: x })) })), ...extra });
/** Прогон, где нужные разделы стоят на заданных местах. */
const row = (q, places) => ({ id: q.id, chunks: 900, sections: 600, sectionsAt: { 50: 40, 100: 70, 200: 150 }, places, top: [['x:top', 1, 1]] });

try {
  // Раздел из chunk_id
  assert.equal(sectionOf('api:message:3:abc'), 'api:message');
  assert.equal(sectionOf('faq:a:b:0:abc'), 'faq:a:b');
  assert.throws(() => sectionOf('api:message'), /chunk_id/);

  // Несколько фрагментов одного раздела и равные баллы
  const names = { 1: 'a', 2: 'a', 3: 'b', 4: 'c', 5: 'a' }; const by = (n) => names[n];
  const list = groupSections([[2, 9], [1, 8], [3, 7], [4, 7], [5, 1]], by);
  assert.deepEqual(list, [{ place: 1, section: 'a', score: 9, chunk: 2 }, { place: 2, section: 'b', score: 7, chunk: 3 }, { place: 3, section: 'c', score: 7, chunk: 4 }]);
  assert.deepEqual(placesOf(list, ['c', 'a', 'z']), { c: 3, a: 1, z: null });
  assert.equal(sectionsAt([[2, 9], [1, 8], [3, 7]], by, 2), 1);
  assert.deepEqual(groupSections([], by), []);

  // Границы мест
  const q1 = ask('q1', [['s']]);
  for (const [place, hit5, rr10, hit20] of [[1, true, 1, true], [5, true, 0.2, true], [6, false, 1 / 6, true], [10, false, 0.1, true], [11, false, 0, true], [20, false, 0, true], [21, false, 0, false], [400, false, 0, false], [null, false, 0, false]]) {
    const s = scoreQuestion(q1, row(q1, { s: place }));
    assert.deepEqual([s.hit5, s.hit20, s.all5, s.place], [hit5, hit20, hit5, place]); near(s.rr10, rr10);
  }
  // Пустой прогон и ошибка считаются промахом, пропавшее место останавливает расчёт
  for (const r of [undefined, { id: 'q1', error: 'сбой' }]) assert.deepEqual([scoreQuestion(q1, r).hit5, scoreQuestion(q1, r).rr10, scoreQuestion(q1, r).place], [false, 0, null]);
  assert.throws(() => scoreQuestion(q1, row(q1, {})), /нужен новый прогон/);

  // Два факта: Hit@5 хватает одного, для полного ответа нужны оба. Источники одного факта взаимозаменяемы
  const q2 = ask('q2', [['a', 'b'], ['b', 'c']], { type: 'multi', lang: 'ru' });
  assert.deepEqual(evidence(q2), ['a', 'b', 'c']);
  const two = (a, b, c) => { const s = scoreQuestion(q2, row(q2, { a, b, c })); return [s.hit5, s.all5, s.place]; };
  assert.deepEqual(two(2, null, 9), [true, false, 2]); assert.deepEqual(two(2, null, 5), [true, true, 2]);
  assert.deepEqual(two(null, 4, null), [true, true, 4]); assert.deepEqual(two(6, 7, 8), [false, false, 6]);

  // Знаменатель: отказ не входит, пустой список входит
  const q3 = ask('q3', []); const q4 = ask('q4', [['s']], { lang: 'ru' }); const all = [q1, q2, q3, q4];
  const rowsA = [row(q1, { s: 2 }), row(q2, { a: 1, b: null, c: 7 }), row(q3, {}), { ...row(q4, { s: null }), chunks: 0, sections: 0, top: [] }];
  const a = summarize(all, rowsA);
  assert.deepEqual([a.n, a.hit5, a.hit20, a.all5, a.many], [3, 2, 2, 1, { n: 1, all5: 0, ids: [] }]); near(a.mrr10, 0.5);
  assert.deepEqual(a.lang, { en: { n: 1, hit5: 1, hit20: 1 }, ru: { n: 2, hit5: 1, hit20: 1 } });
  const b = summarize(all, [row(q1, { s: 6 }), row(q2, { a: 1, b: 2, c: 7 }), row(q3, {}), row(q4, { s: 5 })]);
  assert.deepEqual(overlap(a, b, 'hit5'), { both: ['q2'], onlyA: ['q1'], onlyB: ['q4'], none: [] });
  assert.deepEqual(overlap(a, b, 'hit20'), { both: ['q1', 'q2'], onlyA: [], onlyB: ['q4'], none: [] });

  // Правило выбора модели
  for (const [bge, qwen, want] of [[13, 15, 'qwen'], [14, 15, 'bge'], [15, 15, 'bge'], [15, 14, 'bge'], [15, 13, 'bge'], [0, 2, 'qwen']]) assert.equal(chooseModel({ bge, qwen }), want);

  // Отчёт: чужие вопросы и неполный набор отклоняются
  const set = { name: 'проба', labelsSha: 'L', questions: all }; const text = (head, rows) => [head, ...rows].map((r) => JSON.stringify(r)).join('\n');
  const head = { method: 'bm25', labels: 'L', translation: null };
  assert.throws(() => parseRun(text({ ...head, labels: 'M' }, rowsA), set), /других вопросах/);
  assert.throws(() => parseRun(text(head, rowsA.slice(1)), set), /набор вопросов/);
  const shown = report(set, { bm25: parseRun(text(head, rowsA), set) });
  assert.match(shown, /\| BM25 \| 2 \| 0,500 \| 2 \| 1 \| 1 \| 1 \|/); assert.match(shown, /\| q4 \| ru \| exact \| нет \|/);

  // Время: состав слагаемых, прибавленное ожидание, тайм-аут, ошибка и упавший запрос. На странице на 100 мс дольше, чем на платформе
  const line = (i, state, parts, late = 0) => [i, 0, parts[7] + 10 + 100 + late, 1000, 1000 + parts[7] + 10, 0, 1, parts, 5000, 3, state];
  const good = [5, 200, 6, 7, 20, 4, 8, 250]; const cut = [5, 1500, 6, 7, 0, 0, 0, 1518];
  const lines = Array.from({ length: 97 }, (_, i) => line(i, 'ok', good, i === 50 ? 40 : 0)).concat([line(97, 'timeout', cut), line(98, 'error', cut), [99, 0, 5, 0, 0, '500', 0, 0, 0, 0]]);
  const [t] = analyse([{ info: { name: 'realAsk', title: 'Вопросы', parallel: 1, input: { saved: false }, stop: '', at: '' }, rows: lines }]);
  assert.deepEqual(t.counts, { ok: 97, timeout: 1, error: 1, dense: 97 }); assert.deepEqual([t.tries, t.failed, t.wrong, t.ver], [100, 1, 0, 3]);
  assert.deepEqual([t.times.BM25.length, t.times.BM25[0], t.times.BM25[50]], [99, 18, 58]); assert.equal(t.times.Dense[0], 237); assert.equal(t.times['Dense без эмбеддинга'][0], 37); assert.equal(t.times['Эмбеддинг, первый запрос с вопросом'].length, 20);
  assert.deepEqual(t.times['Ответ при отказе модели'], [1518, 1518]); assert.match(t.notes[0], /100 вызовов без срока/); assert.match(print([t]), /тайм-аутов 1, ошибок 1/);
  assert.throws(() => analyse([{ info: { name: 'realAsk', title: '', parallel: 1, input: {} }, rows: [line(0, 'ok', good), line(1, 'ok', good).with(9, 1)] }]), /разные версии/);
  console.log('Метрики и отчёт: проверены');

  // Тело запроса совпадает с образцом, локальный код и стенд отправляют одно и то же
  const samples = { bge: ['@cf/baai/bge-m3', { query: '{"text":["как","how"]}', document: '{"text":["как","how"]}' }], qwen: ['@cf/qwen/qwen3-embedding-0.6b', { query: '{"queries":["как","how"]}', document: '{"documents":["как","how"]}' }] };
  const vec = (i) => Array.from({ length: DIM }, (_, k) => Math.sin(i * 97 + k * (i + 1)) + (k === i ? 3 : 0));
  const reply = (vectors, status = 200, extra = {}) => ({ status, text: JSON.stringify({ result: { data: vectors }, success: status === 200, ...extra }) });
  for (const [model, [id, bodies]] of Object.entries(samples)) for (const [kind, body] of Object.entries(bodies)) {
    const local = httpRequest(model, kind, ['как', 'how'], { account: 'acc', token: 'key' });
    assert.equal(local.options.body, body); assert.ok(local.url.endsWith(`/accounts/acc/ai/run/${id}`));
    let sent; state.fetch = async (url, options) => { sent = { url, options }; const r = reply([vec(1), vec(2)]); return { status: r.status, ok: true, text: async () => r.text }; };
    assert.equal((await embedKind(model, kind, ['как', 'how'])).length, 2); assert.deepEqual(sent, local); state.fetch = null;
  }
  assert.throws(() => embedRequest('gemma', 'query', ['x']), /модель/); assert.throws(() => embedRequest('bge', 'text', ['x']), /вид текста/);
  for (const bad of [[], [''], [1], Array(33).fill('x')]) assert.throws(() => embedRequest('bge', 'query', bad), /непустых/);

  // Неверный ответ останавливает сборку без повторов и без записи в кеш
  const broken = { 'векторов 1': [vec(1)], 'размерность 3': [vec(1), [1, 2, 3]], нечисловые: [vec(1), [NaN, ...vec(2).slice(1)]], нулевой: [vec(1), Array(DIM).fill(0)] };
  for (const [message, data] of Object.entries(broken)) {
    let calls = 0; const root = path.join(tmp, `bad${message}`);
    await assert.rejects(vectorsFor({ root, model: 'bge', kind: 'document', texts: ['a', 'b'], pause: 0, send: async () => { calls++; return reply(data); } }), new RegExp(message));
    assert.equal(calls, 1); assert.deepEqual(fs.readdirSync(path.join(root, 'cache/bge')), []);
  }
  assert.throws(() => parseVectors(200, '{"result":{"data":[[NaN]]}}', 1), /не JSON/);

  // Повторы, дневной лимит, продолжение с сохранённого места, порядок и повторяющиеся тексты
  const texts = Array.from({ length: 70 }, (_, i) => (i === 69 ? 'текст 3' : `текст ${i}`)); const number = (t) => Number(t.split(' ')[1]);
  const answers = async (m, k, t) => reply(t.map((x) => vec(number(x))));
  let calls = 0; const flaky = (statuses) => async (...x) => { const s = statuses[calls++]; if (s === 'обрыв') throw new TypeError('fetch failed'); return s ? reply([], s, { errors: [{ message: 'busy' }] }) : answers(...x); };
  assert.equal((await callModel(flaky(['обрыв', 503]), 'bge', 'document', ['текст 1'], 0)).length, 1); assert.equal(calls, 3);
  calls = 0; await assert.rejects(callModel(flaky([500, 500, 500, 500]), 'bge', 'document', ['текст 1'], 0), /HTTP 500/); assert.equal(calls, 3);
  calls = 0; await assert.rejects(callModel(flaky([400]), 'bge', 'document', ['текст 1'], 0), /HTTP 400/); assert.equal(calls, 1);
  const root = path.join(tmp, 'cache'); const opts = { root, model: 'bge', kind: 'document', texts, pause: 0 }; calls = 0;
  const limited = async (...x) => (++calls === 2 ? reply([], 429, { errors: [{ code: 4006, message: 'you have used up your daily free allocation of 10,000 neurons' }] }) : answers(...x));
  await assert.rejects(vectorsFor({ ...opts, send: limited }), /дневной лимит/); assert.equal(calls, 2);
  const rest = await vectorsFor({ ...opts, send: answers }); assert.equal(rest.calls, 2); // 69 разных текстов, 32 уже сохранены
  const again = await vectorsFor({ ...opts, send: () => assert.fail('лишний вызов') }); assert.equal(again.calls, 0);
  texts.forEach((t, i) => assert.deepEqual(again.vectors[i], normalize(vec(number(t)))));
  assert.notEqual(cacheFile(root, 'qwen', 'query', 'x'), cacheFile(root, 'qwen', 'document', 'x'));
  assert.throws(() => cached(root, 'bge', 'query', 'нет такого'), /нет в кеше/);

  // Проверка порядка замечает перестановку, манифест замечает изменённый байт
  const check = (vectors) => verifyOrder({ model: 'bge', texts, vectors, send: answers, pause: 0 });
  assert.deepEqual((await check(again.vectors)).map((r) => r.ok), [true, true, true]);
  const swapped = [...again.vectors]; [swapped[0], swapped[1]] = [swapped[1], swapped[0]]; assert.equal((await check(swapped))[0].ok, false);
  const saved = saveCorpus(root, 'bge', again.vectors); assert.equal(saveCorpus(root, 'bge', again.vectors).date, saved.date);
  assert.deepEqual(loadCorpus(root, 'bge', 70).vectors, again.vectors); assert.throws(() => loadCorpus(root, 'bge', 69), /манифесту/);
  const bin = path.join(root, 'vectors/bge', fs.readdirSync(path.join(root, 'vectors/bge')).find((f) => f.endsWith('.f32')));
  const bytes = fs.readFileSync(bin); bytes[5000] ^= 1; fs.writeFileSync(bin, bytes); assert.throws(() => loadCorpus(root, 'bge', 70), /манифесту/);
  console.log('Запросы и векторы: проверены');

  // nearest: без нового параметра прежний ответ, с ним полный список с баллами, равные баллы по номеру
  const cfg = ['f32', DIM, 'blk']; const size = 300; const unit = (k) => { const v = new Float32Array(DIM); v[k % 40] = 1; return v; };
  const pack = (from, to) => { const x = new Float32Array((to - from) * DIM); for (let i = from; i < to; i++) x.set(unit(i), (i - from) * DIM); return new Uint8Array(x.buffer); };
  const parts = [[[KEY, 0, pack(0, BLOCK)]], [[KEY + 1, 0, pack(BLOCK, size)]]]; const query = new Float32Array(DIM); for (let k = 0; k < 40; k++) query[k] = (40 - k) / 100;
  const expected = Array.from({ length: size }, (_, i) => [i + 1, query[i % 40]]).sort((x, y) => y[1] - x[1] || x[0] - y[0]);
  const short = nearest(parts, 1, size, cfg, query); const long = nearest(parts, 1, size, cfg, query, Infinity);
  assert.deepEqual([short.ids, short.seen], [expected.slice(0, 50).map((x) => x[0]), size]); assert.equal(short.scores.length, 50);
  assert.deepEqual(long.ids.map((id, i) => [id, long.scores[i]]), expected);

  // Вымышленный корпус проходит тот же путь, что и настоящий
  const body = (i) => `Section ${i}\n${i % 3 ? 'send photo' : 'webhook secret'} word${i} ${'the '.repeat(i % 5)}`;
  const chunks = Array.from({ length: 120 }, (_, i) => ({ chunk_id: `api:s${i >> 1}:${i & 1}:h${i}`, section_id: `api:s${i >> 1}`, text: body(i) }));
  const data = chunks.map((c) => JSON.stringify(c) + '\n').join(''); const manifest = JSON.stringify({ chunks_sha256: sha(data) }); const dir = path.join(tmp, sha(manifest));
  fs.mkdirSync(dir); fs.writeFileSync(`${dir}/chunks.jsonl`, data); fs.writeFileSync(`${dir}/manifest.json`, manifest);
  const corpus = await openCorpus(dir); assert.equal(corpus.n, 120);
  assert.deepEqual(wordsOf('Send photo, send word7 как'), ['send', 'photo', 'word7', 'как']);
  const lex = await lexical(corpus, 'word7 photo', Infinity); assert.equal(lex[0][0], 8); assert.equal(lex.length, 80);
  assert.deepEqual(await lexical(corpus, 'как отправить', Infinity), []); assert.equal((await lexical(corpus, 'word7 photo')).length, 50);
  putVectors(chunks.map((_, i) => normalize(vec(i)))); const d = await dense(corpus, normalize(vec(7)), Infinity); assert.equal(d.length, 120); assert.equal(d[0][0], 8); near(d[0][1], 1, 1e-6);
  const r = record(ask('q', [['api:s3', 'api:none']]), lex, lex.slice(0, 50), corpus.sectionByChunk);
  assert.deepEqual([r.places, r.top.length, r.top[0][0]], [{ 'api:s3': 1, 'api:none': null }, 20, 'api:s3']);
  assert.throws(() => record(ask('q', []), lex, lex.slice(1, 51), corpus.sectionByChunk), /отличается/);
  assert.equal(sqlite.prepare("SELECT status FROM r1_versions").get().status, 'verified'); // до ready без векторов не доходит
  console.log('Поиск на локальной базе: проверен');

  // Файлы вопросов: только известные хеши, контроль закрыт при любом написании пути
  for (const p of ['../iteration-1/local/holdout/holdout.jsonl', '../iteration-1/LOCAL/Holdout/x', '../iteration-1/local/./holdout', '../iteration-1/data/../local/holdout/receipt.json']) { assert.throws(() => guard(path.join(HERE, p)), /контрольная/); assert.throws(() => loadQuestions(path.join(HERE, p)), /контрольная/); }
  const hold = path.join(tmp, 'local/holdout'); fs.mkdirSync(hold, { recursive: true }); fs.symlinkSync(hold, path.join(tmp, 'link'), 'junction'); fs.writeFileSync(path.join(hold, 'q.jsonl'), '{}\n');
  assert.throws(() => loadQuestions(path.join(tmp, 'link/q.jsonl')), /контрольная/);
  fs.writeFileSync(path.join(tmp, 'other.jsonl'), '{}\n'); assert.throws(() => loadQuestions(path.join(tmp, 'other.jsonl')), /неизвестный файл/); assert.throws(() => loadQuestions(), /явный путь/);
  assert.equal(isMain(import.meta.url), true);
  console.log('Доступ к файлам вопросов: проверен');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
