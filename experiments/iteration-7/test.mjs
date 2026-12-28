// Проверки без сети и ключей: node test.mjs. Затронутые вопросы сверяются, если есть локальная сборка корпуса.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BUILD } from '../iteration-2/data.mjs';
import { revise } from './review.mjs';
import { LIMITS, PARALLEL, blind, compare, decide, load, planOf, prepareAll, report, runAll } from './threshold.mjs';

// Раздел из 4000 знаков при пороге 3600 режется, при 6000 идёт целиком. Короткий не меняется
const body = (n) => `T > S\n${'x'.repeat(n)}`; const chunks = { 'api:long': [[1, body(2000), [{ block: 1, row: 0 }]], [2, body(2000), [{ block: 2, row: 0 }]]], 'api:short': [[3, body(100), [{ block: 1, row: 0 }]]] };
const fact = (section_id, block) => ({ fact: 'f', evidence: [{ section_id, places: [{ block, row: 0 }] }] }); const q = (id, facts, action = 'answer') => ({ id, lang: 'en', question: 'How?', action, facts, boundary: 'b' });
const list = prepareAll([q('a', [fact('api:long', 1)]), q('b', [fact('api:short', 1)]), q('c', [], 'refuse')], [[['api:long', 1, 2]], [['api:short', 1, 3]], [['api:long', 1, 2]]], (s) => chunks[s]);
assert.deepEqual(list.map((x) => x.changed), [true, false, true]); assert.deepEqual([list[0].by[3600].full, list[0].by[6000].full], [false, true]);
const plan = planOf(list); assert.equal(plan.length, 8); assert.equal(new Set(plan.map((p) => p.key)).size, 8);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'threshold-')); const file = path.join(dir, 'answers.jsonl'); const head = { kind: 'answers' };
const reply = (text) => ({ status: 200, text: JSON.stringify({ choices: [{ message: { content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 10 } }) });
let now = 0; let most = 0; let calls = 0; const send = async () => { calls++; most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 5)); now--; return reply('STATUS: answer\nUse it [1].'); };
let broken = 3; await assert.rejects(runAll({ plan, head, file, send: async (...a) => { if (broken-- === 0) throw new Error('used up your daily free allocation'); return send(...a); } }), /дневной лимит/); const saved = fs.readFileSync(file, 'utf8').trim().split('\n').length - 1; assert.ok(saved >= 3 && saved < 8);
await runAll({ plan, head, file, send }); assert.equal(calls, 8); assert.equal(most, PARALLEL); await assert.rejects(runAll({ plan, head: { kind: 'x' }, file, send }), /другим кодом/);
const rows = fs.readFileSync(file, 'utf8').trim().split('\n').slice(1).map((l) => JSON.parse(l)); fs.rmSync(dir, { recursive: true });

const view = blind(list, rows); assert.equal(view.length, 8); for (const r of view) for (const k of ['limit', 'run', 'sources', 'ms']) assert.ok(!(k in r), k);
const grades = view.map((r) => ({ key: r.key, facts: r.facts ? [true] : [], unsupported: false, refused: r.id === 'c' }));
// С коротким контекстом модель не получила место с фактом: источник его не подтверждает, хотя факт назван верно
const { sums, keep } = compare(list, rows, grades); assert.deepEqual([sums[3600].solved, sums[6000].solved, sums[6000].refusals, keep], [[], ['a'], ['c'], 6000]); assert.match(report(list, rows, grades), /остаётся/);
assert.throws(() => compare(list, rows, grades.slice(1)), /оценки/); assert.throws(() => compare(list, rows.slice(1), grades), /нужно 8/);
const s = (solved, refusals, unsupported) => ({ solved: Array(solved), refusals: Array(refusals), outcomes: { unsupported } });
assert.deepEqual([decide(s(3, 1, 1), s(3, 1, 1)), decide(s(3, 1, 1), s(3, 0, 0)), decide(s(3, 1, 0), s(5, 1, 1))], [6000, null, null]); assert.deepEqual(LIMITS, [3600, 6000]);
{ const [g] = grades; const fix = { key: g.key, was: false, unsupported: true, note: 'n' }; const out = revise(grades, [fix]); assert.deepEqual([out[0].unsupported, g.unsupported, out.slice(1)], [true, false, grades.slice(1)]);
  for (const bad of [[fix, fix], [{ ...fix, key: 'x' }], [{ ...fix, was: true }], [{ ...fix, unsupported: 1 }]]) assert.throws(() => revise(grades, bad)); }
console.log('Прогон, слепая оценка и решение: проверено');
if (fs.existsSync(BUILD)) { assert.deepEqual(load().filter((x) => x.changed).map((x) => x.question.id), ['006', '008', '009', '010', '014', '017', '018', '019'].map((n) => `dev-${n}`)); console.log('Затронутые вопросы: 8 из 20'); } else console.log('Локальной сборки корпуса нет, вопросы не сверялись');
