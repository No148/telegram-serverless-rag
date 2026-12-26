// Итерация 1. Проверяет режим реального корпуса на локальной SQLite. Подменяет только SDK.
//   node scripts/real_test.mjs [corpus_id] [версия на стенде] [файл серий]
// Без corpus_id работает на вымышленных текстах. Со сборкой прогоняет ещё и её целиком.
// С файлом серий сверяет длину каждого сохранённого ответа с ответом этой сборки: так видно, на какой версии шёл замер.
// Номер версии нужен тот же, что на стенде: из него получаются искусственные векторы.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

process.chdir(path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const sqlite = new DatabaseSync(':memory:');
const kv = new Map([['owner', 7]]);
let failOn = null; // обрыв связи перед запросом, который содержит эту строку
globalThis.fakeSdk = {
  db: {
    async run(sql, p = {}) { if (failOn && sql.includes(failOn)) { failOn = null; throw new Error('обрыв'); } sqlite.prepare(sql).run(p); },
    // Числовое имя столбца встало бы впереди id
    async values(sql, p = {}) { return sqlite.prepare(sql.replace('id, 0, v', 'id, 0 AS norm, v')).all(p).map(Object.values); },
  },
  cache: { async get() { return null; } },
  kv: { async get(k) { return kv.get(k) ?? null; } },
  EndpointError: class extends Error { constructor(m, p) { super(m); this.parameters = p; } },
};
registerHooks({ resolve: (name, ctx, next) => (name === 'sdk' ? { url: 'data:text/javascript,export const { db, cache, kv, EndpointError } = globalThis.fakeSdk;', format: 'module', shortCircuit: true } : next(name, ctx)) });
const { default: admin } = await import('../tgcloud/tasks/r1_admin.js');
const { default: search } = await import('../tgcloud/endpoints/realSearch.js');
const { default: versions } = await import('../tgcloud/endpoints/realVersions.js');
const { split, load } = await import('./real_import.mjs');
const { QUERIES } = await import('../tgcloud/lib/real_queries.js');

const sha = (x) => createHash('sha256').update(x).digest('hex');
const owner = { initData: { user: { id: 7 } } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'real-'));
function fake(name, texts) {
  const data = texts.map((text, i) => JSON.stringify({ chunk_id: `${name}:${i}`, text }) + '\n').join('');
  const manifest = JSON.stringify({ chunks_sha256: sha(data) }); const dir = path.join(tmp, sha(manifest)); fs.mkdirSync(dir);
  fs.writeFileSync(`${dir}/chunks.jsonl`, data); fs.writeFileSync(`${dir}/manifest.json`, manifest);
  return dir;
}
const texts = Array.from({ length: 300 }, (_, i) => `SECRET ${i} ${QUERIES[i % 100].join(' ')} общий текст`);
const logs = []; const log = (r) => logs.push(r);
const run = (ver, build, extra) => load({ corpus: `c${ver}`, ver, build, call: admin, log, ...extra });
const clone = (x) => JSON.parse(JSON.stringify(x));

try {
  const build = split(fake('one', texts), 4000);
  assert.ok(build.parts.length > 5 && build.parts.every((p) => p.bytes <= 4000));
  assert.throws(() => split(fake('long', ['x '.repeat(256)]), 4000), /256 слов/);
  const [a, b] = [fake('a', texts), fake('b', texts)]; // чужая сборка целиком в каталоге другой
  for (const f of ['manifest.json', 'chunks.jsonl']) fs.copyFileSync(`${b}/${f}`, `${a}/${f}`);
  assert.throws(() => split(a, 4000), /идентификатору сборки/);

  // Не все части: проверка неполная, индекс и активация закрыты
  assert.equal((await run(1, build, { only: 1 })).complete, false);
  await assert.rejects(admin({ action: 'text', ver: 1 }), /состояние loading/);
  await assert.rejects(admin({ action: 'verify', ver: 1, hashes: build.parts.map((p) => p.sha) }), /неполная/);
  await assert.rejects(versions({ activate: 1 }, owner), (e) => e.parameters.code === 'NOT_READY');

  // Повтор безопасен, другое содержимое и неверный хеш отклоняются
  const [first, second] = build.parts;
  assert.equal((await admin({ action: 'part', ver: 1, ...first })).repeat, true);
  const other = clone(first.docs); other[0][2] += '!';
  await assert.rejects(admin({ action: 'part', ver: 1, part: 1, docs: other, sha: sha(JSON.stringify(other)) }), /другим содержимым/);
  await assert.rejects(admin({ action: 'part', ver: 1, part: 2, docs: other, sha: first.sha }), /хеш не совпал/);
  await assert.rejects(admin({ action: 'part', ver: 1, part: 2, docs: other, sha: sha(JSON.stringify(other)) }), /пересекается/);
  await assert.rejects(admin({ action: 'begin', ver: 1, corpus: 'x', chunksSha: 'x', n: 1, parts: 1 }), /занята/);

  // Обрыв между текстами и записью о части, затем продолжение
  failOn = 'INSERT INTO r1_parts';
  await assert.rejects(admin({ action: 'part', ver: 1, ...second }), /обрыв/);
  assert.deepEqual(await run(1, build), { ready: true, n: 300, vectorBytes: 300 * 4096 });
  assert.ok(!JSON.stringify(logs).includes('SECRET'), 'текст попал в журнал');

  // Порча после загрузки видна при сверке
  await run(3, build, { only: 0 });
  for (const p of build.parts) await admin({ action: 'part', ver: 3, ...p });
  sqlite.exec("UPDATE r1_docs SET body = body || '!' WHERE ver = 3 AND num = 300");
  await assert.rejects(admin({ action: 'verify', ver: 3, hashes: build.parts.map((p) => p.sha) }), /отличается/);

  // Доступ, поиск, переключение и откат без указания версии
  await assert.rejects(search({ i: 0 }, {}), (e) => e.parameters.code === 'NO_USER');
  await assert.rejects(versions({ activate: 1 }, { initData: { user: { id: 8 } } }), (e) => e.parameters.code === 'OWNER_ONLY');
  await assert.rejects(search({ i: 0 }, owner), (e) => e.parameters.code === 'NO_VERSION');
  await run(2, split(fake('two', texts), 4000)); // те же тексты, другая версия
  for (const ver of [1, 2, 1]) {
    assert.equal((await versions({ activate: ver }, owner)).active, ver);
    for (let i = 0; i < 100; i++) { const r = await search({ i }, owner); assert.equal(r.ver, ver); assert.ok(r.right, `запрос ${i}`); assert.equal(r.found.length, 5); }
  }
  // Пропавший документ и строка чужой версии с тем же текстом
  const { found } = await search({ i: 0 }, owner); const id = 1e6 + found[0].id;
  sqlite.exec(`UPDATE r1_docs SET ver = 2 WHERE id = ${id}`); assert.equal((await search({ i: 0 }, owner)).right, false);
  sqlite.exec(`UPDATE r1_docs SET ver = 1, num = num + 1 WHERE id = ${id}`); assert.equal((await search({ i: 0 }, owner)).right, false);
  sqlite.exec(`DELETE FROM r1_docs WHERE id = ${id}`); assert.equal((await search({ i: 0 }, owner)).right, false);
  console.log('Вымышленный корпус: загрузка, отказы, переключение и подмены проверены');

  const [corpus, ver, series] = [process.argv[2], Number(process.argv[3] ?? 9), process.argv[4]];
  if (corpus) {
    const real = split(`../iteration-1/local/builds/${corpus}`, 60000);
    for (const { name } of sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'r1!_%' ESCAPE '!'").all()) sqlite.exec(`DELETE FROM ${name}`);
    await run(ver, real); await versions({ activate: ver }, owner);
    const sizes = []; const replies = []; for (let i = 0; i < 100; i++) { const r = await search({ i }, owner); assert.ok(r.right, `запрос ${i}`); sizes.push(JSON.stringify(r).length); replies.push({ ...r, found: r.found.map((f) => ({ ...f, score: Number(f.score.toPrecision(14)) })) }); } // платформа отдаёт дробные числа с 14 значащими цифрами
    sizes.sort((a, b) => a - b);
    console.log(`Реальный корпус: ${real.n} фрагментов, частей ${real.parts.length}, запросов 100, верных 100, длина ответа ${sizes[0]}/${sizes[50]}/${sizes[99]}`);
    if (series) for (const line of fs.readFileSync(series, 'utf8').trim().split('\n')) for (const [k, s] of JSON.parse(line).result.entries) if (s.info.name === 'realSearch') {
      // Время частей берём из строки: от него зависит число цифр. Начало и конец всегда по 13 цифр, номер версии на стенде из одной
      const same = s.rows.filter((r) => !r[5] && r[8] === JSON.stringify({ ...replies[r[0]], start: 1e12, end: 1e12, parts: r[7] }).length).length;
      console.log(`${k}: длина ответа совпала у ${same} из ${s.rows.length}`);
    }
  }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
