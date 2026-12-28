// Offline check of both reports. Only the optional export reads private files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { args, loadQuestions, loadChunks } from '../iteration-2/data.mjs';
import { bySection } from '../iteration-4/context.mjs';
import { judge } from '../iteration-4/metrics.mjs';
import { HERE, loadTypes } from './control.mjs';
import { hybridTime, loadRuns, report } from './report.mjs';
import { items, join, planOf, report as answerReport } from './answers.mjs';

const dir = path.join(HERE, 'results', 'holdout');
const read = (file) => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
const rows = (file) => read(file).trim().split('\n').map(JSON.parse);
const grades = rows(path.join(dir, 'grades.jsonl'));
const file = path.join(dir, 'audit.jsonl');
const a = args();
if (a.dev) {
  const set = loadQuestions(a.dev);
  assert.equal(set.name, 'holdout');
  const [head, ...raw] = rows(path.join(HERE, 'local', 'answers.jsonl'));
  assert.equal(head.labels, set.labelsSha);
  assert.equal(head.mode, 'rrf');
  const list = items(set, loadRuns(set, dir), head.mode, bySection(loadChunks()));
  assert.deepEqual(raw.map((r) => r.key), planOf(list).map((p) => p.key));
  const attempts = join(list, raw, grades);
  const safe = list.map(({ question: q, full, sources }) => ({
    id: q.id, lang: q.lang, action: q.action, full,
    evidence: q.facts.map((f) => f.evidence.map((e) => e.section_id)),
    attempts: attempts.filter((x) => x.row.id === q.id).map(({ question, row, grade }) => {
      assert.deepEqual(row.sources, sources.map(({ n, section, covers }) => ({ n, section, covers })));
      const { key, run, ms, totalMs, neurons, tries, finish } = row;
      const { outcome, sourced, format } = judge(question, row, grade);
      return { key, run, ms, totalMs, neurons, tries, finish, sourced, format, outcome };
    }),
  }));
  assert.equal(answerReport(list, raw, grades, loadTypes(set)).trim(), read(path.join(dir, '../answers.md')).trim());
  process.stdout.write(safe.map((x) => JSON.stringify(x) + '\n').join(''));
} else {
  const data = rows(file);
  const questions = data.map(({ id, lang, action, evidence }) => ({
    id, lang, action, facts: evidence.map((sections) => ({ evidence: sections.map((section_id) => ({ section_id })) })),
  }));
  const set = { name: 'holdout', labelsSha: '84f347aad6146007936a1de20c2cb9e61300c12cf7d78567d93ff56fa537ff67', questions };
  assert.equal(data.length, 60);
  const runs = loadRuns(set, dir);
  assert.equal(report(set, runs, loadTypes(set), hybridTime()).trim(), read(path.join(dir, '../search.md')).trim());
  const byKey = new Map(grades.map((g) => [g.key, g]));
  const seen = new Set();
  for (const q of data) {
    assert.deepEqual(q.attempts.map((r) => r.run).sort(), [1, 2]);
    for (const r of q.attempts) {
      assert.ok(!seen.has(r.key)); seen.add(r.key);
      const g = byKey.get(r.key);
      assert.equal(g.facts.length, q.evidence.length);
      assert.equal(r.finish, 'stop'); assert.equal(r.tries, 1);
      assert.ok(!r.format.includes('другой язык'));
      const ok = q.action === 'answer' ? !g.refused && g.facts.every(Boolean) && r.sourced.every(Boolean) : g.refused;
      assert.equal(r.outcome, g.unsupported ? 'unsupported' : ok ? 'solved' : 'incomplete');
    }
  }
  assert.equal(seen.size, grades.length);
  const ask = data.filter((q) => q.action === 'answer');
  const both = (qs) => qs.filter((q) => q.attempts.every((r) => r.outcome === 'solved')).length;
  const all = data.flatMap((q) => q.attempts).sort((x, y) => x.ms - y.ms);
  const ms = (p) => all[Math.ceil(p * all.length) - 1].ms;
  console.log({ answerable: ask.length, full: ask.filter((q) => q.full).length, solvedTwice: both(ask),
    refusedTwice: both(data.filter((q) => q.action !== 'answer')), attempts: all.length,
    p50: ms(.5), p95: ms(.95), max: ms(1), neurons: +all.reduce((n, r) => n + r.neurons, 0).toFixed(2) });
}
