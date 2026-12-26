// Проверки объединения на вымышленных данных: node test.mjs. Без сети, ключей, корпуса и настоящих списков.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEPTH, K, fuseSections } from '../iteration-0/tgcloud/lib/rrf.js';
import { loadQuestions, sha } from '../iteration-2/data.mjs';
import { parseRun } from '../iteration-2/report.mjs';
import { HERE, loadLists, run } from './fuse.mjs';
import { candidate, outcome, report, reversedTies, totals, violations } from './report.mjs';

const near = (a, b, eps = 1e-12) => assert.ok(Math.abs(a - b) < eps, `${a} и ${b}`);
/** Список из имён разделов. Номера фрагментов в двух списках не пересекаются. */
const list = (names, from = 0) => names.map((s, i) => [s, 1 - i / 100, from + i + 1]);
const names = (merged) => merged.map((x) => x.section);
const fill = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);
/** Список заданной длины, где раздел стоит на указанном месте. */
const put = (prefix, n, places) => { const out = fill(prefix, n); for (const [s, p] of Object.entries(places)) out[p - 1] = s; return out; };

// Баллы из docs/search.md
{
  const m = fuseSections(list(put('b', 20, { x: 3 })), list(put('d', 20, { x: 3 }), 100));
  assert.equal(m[0].section, 'x'); near(m[0].score, 2 / 63); assert.equal(m[0].score.toFixed(5), '0.03175');
  assert.equal(m.find((x) => x.section === 'b1').score.toFixed(5), '0.01639'); assert.equal(m.length, 39);
}
// Последние места в обоих списках важнее первого места в одном
assert.equal(fuseSections(list(put('b', 20, { x: 20 })), list(put('d', 20, { x: 20 }), 100))[0].section, 'x');

// Равные баллы: зеркальные места и два одиночки. Выше тот, кто выше в dense
{
  const m = fuseSections(list(put('b', 5, { x: 3, y: 5 })), list(put('d', 5, { x: 5, y: 3 }), 100));
  assert.equal(m[0].score, m[1].score); assert.deepEqual(names(m).slice(0, 2), ['y', 'x']);
  assert.deepEqual(names(fuseSections(list(['b1', 'b2']), list(['d1', 'd2'], 100))), ['d1', 'b1', 'd2', 'b2']);
}
// Все 440 сочетаний мест: порядок баллов во float64 тот же, что в целых числах, равны только зеркальные
{
  const one = (p) => (p ? 1 / (K + p) : 0); const all = [];
  for (let b = 0; b <= DEPTH; b++) for (let d = 0; d <= DEPTH; d++) if (b || d) all.push({ b, d, float: one(b) + one(d), top: BigInt(b && d ? 2 * K + b + d : 1), bottom: BigInt((b ? K + b : 1) * (d ? K + d : 1)) });
  assert.equal(all.length, 440);
  for (const x of all) for (const y of all) {
    const exact = x.top * y.bottom - y.top * x.bottom; assert.equal(Math.sign(x.float - y.float), exact > 0n ? 1 : exact < 0n ? -1 : 0);
    if (exact === 0n) assert.ok((x.b === y.b && x.d === y.d) || (x.b === y.d && x.d === y.b));
  }
}
// Пустые и короткие списки, 40 разных разделов, лишние места не читаются
assert.deepEqual(names(fuseSections([], list(['a', 'b', 'c']))), ['a', 'b', 'c']);
assert.deepEqual(names(fuseSections(list(['a', 'b', 'c']), [])), ['a', 'b', 'c']);
assert.deepEqual(fuseSections([], []), []);
assert.deepEqual(names(fuseSections(list(['a']), list(['b', 'a'], 100))), ['a', 'b']);
assert.equal(fuseSections(list(fill('b', 20)), list(fill('d', 20), 100)).length, 40);
assert.equal(fuseSections(list(fill('b', 25)), list(fill('d', 30), 100)).length, 40);
// Повтор раздела внутри списка
assert.throws(() => fuseSections(list(['a', 'b', 'a']), []), /a повторяется в списке bm25/);
assert.throws(() => fuseSections([], list(['a', 'a'])), /повторяется в списке dense/);

// Фрагмент для показа: из списка, где раздел выше, при равных местах из dense
{
  const pick = (b, d) => fuseSections(list(put('b', 5, { x: b })), list(put('d', 5, { x: d }), 100)).find((x) => x.section === 'x');
  assert.equal(pick(2, 4).chunk, 2); assert.equal(pick(4, 2).chunk, 102); assert.equal(pick(3, 3).chunk, 103);
  assert.deepEqual([pick(2, 4).bm25, pick(2, 4).dense], [{ place: 2, chunk: 2 }, { place: 4, chunk: 104 }]);
  const single = fuseSections(list(['x']), list(['y'], 100)).find((x) => x.section === 'x'); assert.deepEqual([single.chunk, single.dense], [1, null]);
}
// Входные списки не меняются
{ const b = list(['a', 'b']); const d = list(['b', 'c'], 100); const before = JSON.stringify([b, d]); fuseSections(b, d); assert.equal(JSON.stringify([b, d]), before); }
console.log('Объединение: проверено');

// Вымышленный набор вопросов: выигрыш, проигрыш, пустой BM25, отказ
const ask = (id, section, lang = 'en') => ({ id, lang, type: 'exact', action: section ? 'answer' : 'refuse', facts: section ? [{ evidence: [{ section_id: section }] }] : [] });
const cases = [
  [ask('q-win', 'x'), put('b', 20, { x: 6 }), put('d', 20, { x: 6 })],
  [ask('q-lose', 'x'), put('c', 20, {}), ['c9', 'c8', 'c7', 'c6', 'x', ...fill('c', 5)]],
  [ask('q-empty', 'd2', 'ru'), [], fill('d', 20)],
  [ask('q-tie', 'y'), ['p', 'q', 'r', 's', 'y'], ['p', 'q', 'r', 's', 'z']],
  [ask('q-no', null), fill('b', 3), fill('d', 20)],
];
const set = { name: 'проба', labelsSha: 'L', questions: cases.map((c) => c[0]) };
const placesIn = (q, sections) => Object.fromEntries(q.facts.flatMap((f) => f.evidence.map((e) => { const i = sections.indexOf(e.section_id); return [e.section_id, i < 0 ? null : i + 1]; })));
const jsonl = (rows) => rows.map((r) => JSON.stringify(r) + '\n').join('');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'it3-'));
const save = (dir, method, lists, head = {}) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `${method}.jsonl`), jsonl([{ method, corpus: 'C', labels: 'L', translation: null, ...head }, ...lists])); };
const rowsOf = (n, from) => cases.map((c) => ({ id: c[0].id, places: placesIn(c[0], c[n]), top: list(c[n], from) }));

try {
  const dir = path.join(tmp, 'lists'); save(dir, 'bm25', rowsOf(1, 0)); save(dir, 'bge', rowsOf(2, 100));
  const lists = loadLists(set, dir); const text = run(set, lists); assert.equal(run(set, lists), text);
  const runs = { ...lists, rrf: parseRun(text, set) };
  assert.equal(runs.rrf.head.lists.bm25, sha(fs.readFileSync(path.join(dir, 'bm25.jsonl')))); assert.deepEqual(runs.rrf.head.params, { k: 60, depth: 20, tie: 'dense' });

  const sums = totals(set, runs); const hits = (s) => s.scored.map((r) => r.place);
  const [win, lose, empty, tie] = hits(sums.rrf); assert.deepEqual([win, empty, tie], [1, 2, 6]); assert.ok(lose > 5 && lose <= 40); assert.equal(sums.rrf.n, 4);
  assert.deepEqual([outcome(false, true), outcome(true, false), outcome(true, true), outcome(false, false)], ['выигрыш', 'проигрыш', 'без изменения', 'без изменения']);
  // Равенство на границе пятёрки: y и z стоят пятыми в разных списках
  assert.equal(reversedTies(set, runs).scored[3].place, 5);
  for (const [rrf, bge, want] of [[16, 15, 'rrf'], [15, 15, 'bge'], [14, 15, 'bge']]) assert.equal(candidate({ rrf: { hit5: rrf }, bge: { hit5: bge } }), want);

  const shown = report(set, runs);
  assert.match(shown, /\| q-win \| en \| 6 \| 6 \| 1 \| выигрыш \| выигрыш \| \+5 \|/); assert.match(shown, /\| q-lose \| en \| нет \| 5 \| \d+ \| без изменения \| проигрыш \| −\d+ \|/);
  assert.match(shown, /исход изменился: q-tie/); assert.match(shown, /\| q-no \| 1 \| d1 \| нет \| 1 \| 0,01639 \|/);

  // Предсказания: верный прогон проходит, каждое нарушение замечено
  const expected = { maxHit5: 2, gains: ['q-win'], misses: ['q-lose'], sameAsDense: ['q-empty'] };
  assert.deepEqual(violations(set, runs, expected), []);
  assert.match(violations(set, runs, { ...expected, maxHit5: 1 }).join(), /больше предела/);
  assert.match(violations(set, runs, { ...expected, gains: [] }).join(), /q-win: неожиданный выигрыш/);
  assert.match(violations(set, runs, { ...expected, misses: ['q-win'] }).join(), /q-win: попал/);
  assert.match(violations(set, runs, { ...expected, sameAsDense: ['q-lose'] }).join(), /q-lose: порядок отличается/);
  const broken = (id, change) => { const rrf = structuredClone(runs.rrf); change(rrf.rows.find((r) => r.id === id).list); return violations(set, { ...runs, rrf }, expected).join(); };
  assert.match(broken('q-win', (l) => l.reverse()), /одного списка стоит выше/);
  assert.match(broken('q-no', (l) => l.unshift(l.pop())), /выше своего места/);
  assert.match(broken('q-empty', (l) => l.reverse()), /q-empty: порядок отличается/);

  // Чужая разметка, другой метод, другой корпус, контрольная выборка
  const bad = path.join(tmp, 'bad'); const load = () => loadLists(set, bad);
  save(bad, 'bm25', rowsOf(1, 0), { labels: 'M' }); save(bad, 'bge', rowsOf(2, 100)); assert.throws(load, /других вопросах/);
  save(bad, 'bm25', rowsOf(1, 0), { method: 'bge' }); assert.throws(load, /внутри метод/);
  save(bad, 'bm25', rowsOf(1, 0), { corpus: 'D' }); assert.throws(load, /разных корпусах/);
  save(bad, 'bm25', rowsOf(1, 0).slice(1)); assert.throws(load, /набор вопросов/);
  const labels = path.join(tmp, 'labels.jsonl'); fs.writeFileSync(labels, jsonl(set.questions)); assert.throws(() => loadQuestions(labels), /неизвестный файл/);
  assert.throws(() => loadLists(set, path.join(tmp, 'local/holdout')), /закрыта до итерации 6/);
  assert.throws(() => loadQuestions(path.join(tmp, 'local/holdout/x.jsonl')), /закрыта до итерации 6/);
  console.log('Прогон и отчёт: проверены');

  // Независимый расчёт на Python: вымышленные вопросы и 300 случайных пар списков
  const python = (dirName, rrf) => spawnSync('python', [path.join(HERE, 'check.py'), '--lists', dirName, '--rrf', rrf], { encoding: 'utf8' });
  if (spawnSync('python', ['--version']).status !== 0) console.log('Сверка с check.py: ПРОПУЩЕНА, нет Python');
  else {
    let seed = 7; const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
    const sample = (pool, n) => { const from = fill('s', pool); return Array.from({ length: Math.min(n, pool) }, () => from.splice(random(from.length), 1)[0]); };
    const many = { name: 'случайные', labelsSha: 'L', questions: Array.from({ length: 300 }, (_, i) => ask(`r${i}`, null)) }; const big = path.join(tmp, 'big');
    for (const [m, from] of [['bm25', 0], ['bge', 100]]) save(big, m, many.questions.map((q) => ({ id: q.id, places: {}, top: list(sample(20 + random(20), random(DEPTH + 1)), from) })));
    const out = path.join(tmp, 'rrf.jsonl'); const whole = run(many, loadLists(many, big)); fs.writeFileSync(out, whole);
    const ok = python(big, out); assert.equal(ok.status, 0, ok.stderr); assert.match(ok.stdout, /Совпали 300 списков/);
    const rows = whole.trimEnd().split('\n').map((l) => JSON.parse(l)); const target = rows.findIndex((r) => r.list?.length > 5);
    for (const [change, message] of [[(l) => l.splice(0, 2, l[1], l[0]), /порядок/], [(l) => { l[0].score += 1e-11; }, /другой балл/], [(l) => { l[0].chunk = 999; }, /фрагмент/]]) {
      const copy = structuredClone(rows); change(copy[target].list); fs.writeFileSync(out, jsonl(copy)); const r = python(big, out); assert.equal(r.status, 1); assert.match(r.stderr, message);
    }
    console.log('Сверка с check.py: проверена');
  }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
