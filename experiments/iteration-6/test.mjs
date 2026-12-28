// Проверки на вымышленных данных и на отладочных вопросах. Модели не вызывает, контрольную выборку не открывает.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { loadQuestions, guard } from '../iteration-2/data.mjs';
import { loadLists } from '../iteration-3/fuse.mjs';
import { HERE, loadTypes, publish, sameSettings } from './control.mjs';
import { byType, changes, chooseMode, hybridTime } from './report.mjs';
import { join, planOf, report, runAll, shown, topOf } from './answers.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'it6-')); const write = (name, rows) => { const f = path.join(tmp, name); fs.writeFileSync(f, rows.map((r) => (typeof r === 'string' ? r : JSON.stringify(r)) + '\n').join('')); return f; };
delete process.env.HOLDOUT; assert.throws(() => guard(path.join(HERE, '../iteration-1/local/holdout/holdout.jsonl')), /закрыта/);

// Режим: гибрид только при строгом перевесе и пройденных порогах
const sums = (rrf, bge) => ({ rrf: { all5: rrf }, bge: { all5: bge } });
assert.equal(chooseMode(sums(11, 10), true), 'rrf'); assert.equal(chooseMode(sums(10, 10), true), 'bge'); assert.equal(chooseMode(sums(9, 10), true), 'bge'); assert.equal(chooseMode(sums(11, 10), false), 'bge'); assert.equal(chooseMode(sums(11, 10), null), 'bge');
assert.equal(hybridTime(), true);

// Метки типов: полные, без лишних, только известные
const set = loadQuestions(path.join(HERE, '../iteration-1/data/dev.jsonl')); const labels = set.questions.map((q, i) => ({ id: q.id, type: i % 2 ? 'mixed' : 'natural' }));
assert.equal(loadTypes(set, write('ok.jsonl', labels)).byId.size, 20); assert.throws(() => loadTypes(set, write('short.jsonl', labels.slice(1))), /не совпали/); assert.throws(() => loadTypes(set, write('odd.jsonl', [{ ...labels[0], type: 'x' }, ...labels.slice(1)])), /неизвестный тип/);

// Другие настройки или другой результат останавливают прогон
const old = fs.readFileSync(path.join(HERE, '../iteration-2/results/dev/bm25.jsonl'), 'utf8'); sameSettings(old, 'bm25'); assert.throws(() => sameSettings(old.replace('"k1":1.2', '"k1":1.3'), 'bm25'), /params/);
const out = path.join(tmp, 'r/a.jsonl'); assert.equal(publish(out, 'a\n'), 'записан'); assert.equal(publish(out, 'a\n'), 'совпал'); assert.throws(() => publish(out, 'b\n'), /отличается/);

// Группы в сумме дают общий итог
const scored = [{ id: 'a', hit5: true, all5: false, rr10: 1 }, { id: 'b', hit5: false, all5: false, rr10: 0 }]; const one = { n: 2, hit5: 1, all5: 0, scored }; const three = { bm25: one, bge: one, rrf: one };
assert.equal(byType(three, { byId: new Map([['a', 'mixed'], ['b', 'natural']]) }).filter((x) => x.m === 'bge' && x.t === 'mixed')[0].rows.length, 1); assert.throws(() => byType(three, { byId: new Map([['a', 'mixed']]) }), /сумма групп/);
assert.deepEqual(changes({ scored }, { scored: [{ ...scored[0], hit5: false }, { ...scored[1], hit5: true }] }, 'hit5'), { gain: ['b'], loss: ['a'] });

// Разделы для контекста одинаковой формы в обоих режимах
const lists = loadLists(set); assert.equal(topOf(lists.bge, 'bge', 0)[0].length, 3); assert.deepEqual(topOf({ rows: [{ list: [{ section: 's', score: 1, chunk: 7 }] }] }, 'rrf', 0), [['s', 1, 7]]);

// Ответы: разбор бота, продолжение, оценка
const q = { id: 'q1', lang: 'en', action: 'answer', type: 'exact', question: 'How?', facts: [{ fact: 'f', evidence: [] }] }; const no = { id: 'q2', lang: 'en', action: 'refuse', type: 'refusal', question: 'Why?', facts: [] };
const list = [q, no].map((question) => ({ question, full: question === q, sources: [{ n: 1, section: 's', text: 'T', covers: question === q ? [0] : [] }] }));
assert.equal(shown({ text: 'STATUS: answer if the excerpts answer the question at least in part\nUse it `[1]`.', sources: [1] }).text, 'STATUS: answer\nUse it [1].');
assert.equal(shown({ text: 'STATUS: yes\nNo [1].', sources: [1] }).text, 'yes\nNo [1].');
const file = path.join(tmp, 'local/answers.jsonl'); let calls = 0; const send = async () => { calls++; return { status: 200, text: JSON.stringify({ choices: [{ message: { content: 'STATUS: answer\nUse it [1].' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1000, completion_tokens: 10 } }) }; };
assert.equal((await runAll({ list, head: { h: 1 }, send, file })).attempts, 4); assert.equal(calls, 4); await runAll({ list, head: { h: 1 }, send, file }); assert.equal(calls, 4); await assert.rejects(runAll({ list, head: { h: 2 }, send, file }), /другим кодом/);
const rows = fs.readFileSync(file, 'utf8').trim().split('\n').slice(1).map((l) => JSON.parse(l)); const grades = rows.map((r) => ({ key: r.key, facts: r.id === 'q1' ? [true] : [], unsupported: false, refused: r.id === 'q2' }));
assert.equal(planOf(list).length, 4); assert.throws(() => join(list, rows, grades.slice(1)), /нет оценок/); assert.throws(() => join(list, rows, [...grades, { key: 'x' }]), /лишняя/);
const text = report(list, rows, grades, { byId: new Map([['q1', 'natural'], ['q2', 'natural']]) }); assert.match(text, /\| С ответом \| 1 \| 1 \| 2 \| 0 \| 0 \| 0 \|/); assert.match(text, /верный отказ \| 1 \| 1 \|/);
fs.rmSync(tmp, { recursive: true }); console.log('Контрольный прогон: проверено');
