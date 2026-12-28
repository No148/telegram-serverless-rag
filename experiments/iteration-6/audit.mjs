// Offline check of both reports. Only the optional export reads private files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { args, loadQuestions, loadChunks } from '../iteration-2/data.mjs';
import { bySection } from '../iteration-4/context.mjs';
import { judge } from '../iteration-4/metrics.mjs';
import { summarize } from '../iteration-2/metrics.mjs';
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
  const types = loadTypes(set);
  assert.equal(report(set, runs, types, hybridTime()).trim(), read(path.join(dir, '../search.md')).trim());
  const hits = Object.fromEntries(Object.entries(runs).map(([method, run]) => [method, summarize(questions, run.rows).scored]));
  for (const type of ['natural', 'mixed']) for (const lang of ['ru', 'en']) {
    const counts = Object.entries(hits).map(([method, list]) => {
      const group = list.filter((row) => row.lang === lang && types.byId.get(row.id) === type);
      return [method, `${group.filter((row) => row.hit5).length}/${group.length}`];
    });
    console.log(type, lang, Object.fromEntries(counts));
  }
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
  const passed = (q) => q.attempts.every((r) => r.outcome === 'solved');
  const both = (qs) => qs.filter(passed).length;
  // Retrospective sensitivity analysis. Keep separate from the frozen grades and search decision.
  const misses = ask.filter((q) => q.full && !passed(q));
  const refusals = misses.filter((q) => q.attempts.every((r) => byKey.get(r.key).refused));
  const nearMisses = misses.filter((q) => ['004', '006', '010', '012', '018', '030', '044', '052'].includes(q.id.slice(-3)));
  assert.equal(nearMisses.length, 8);
  assert.ok(nearMisses.every((q) => q.attempts.every((r) => !byKey.get(r.key).refused)));
  // hold-010 states the fact correctly in both replies. The strict grade rejects an extra claim.
  assert.deepEqual(nearMisses.filter((q) => q.attempts.some((r) => r.outcome === 'unsupported')).map((q) => q.id), ['hold-010']);
  assert.ok(nearMisses.find((q) => q.id === 'hold-010').attempts.every((r) => byKey.get(r.key).facts.every(Boolean)));
  assert.ok(ask.every((q) => q.full || !passed(q)));
  console.log('Post hoc review', { missingEvidence: ask.filter((q) => !q.full).length, strictMissesWithEvidence: misses.length,
    nearMisses: nearMisses.length, refusals: refusals.length, other: misses.length - nearMisses.length - refusals.length,
    estimatedPasses: both(ask) + nearMisses.length, remainingWithEvidence: misses.length - nearMisses.length });
  const all = data.flatMap((q) => q.attempts).sort((x, y) => x.ms - y.ms);
  const ms = (p) => all[Math.ceil(p * all.length) - 1].ms;
  console.log({ answerable: ask.length, full: ask.filter((q) => q.full).length, solvedTwice: both(ask),
    refusedTwice: both(data.filter((q) => q.action !== 'answer')), attempts: all.length,
    p50: ms(.5), p95: ms(.95), max: ms(1), neurons: +all.reduce((n, r) => n + r.neurons, 0).toFixed(2) });
}
