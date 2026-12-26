// Меняют ли спорные случаи выбор модели: перебирает все сочетания решений. Без вызовов моделей.
//   node disputed.mjs --dev ../iteration-1/data/dev.jsonl --refusals data/dev-refusals.jsonl
import fs from 'node:fs';
import path from 'node:path';
import { args, loadQuestions } from '../iteration-2/data.mjs';
import { HERE, filesFrom } from './context.mjs';
import { choose, summarize } from './metrics.mjs';
import { join } from './report.mjs';

// Другое возможное решение по каждому случаю. cites: засчитать номера источников, поставленные в кавычки кода
const OTHER = {
  '7067cd634408': { cites: true }, a9d25f7a86cd: { unsupported: true }, '1ab23285c9ad': { unsupported: true }, '994c6c8d1edd': { unsupported: true },
  '4e75cafdd186': { facts: [true] }, '39b1a604e4fc': { facts: [true, true] }, '7d18c8b43b1e': { unsupported: false }, c939d92a60e7: { unsupported: false },
};
const read = (name) => fs.readFileSync(path.join(HERE, 'results/dev', name), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const questions = filesFrom(args()).flatMap((f) => loadQuestions(f).questions); const answers = read('answers.jsonl').slice(1); const grades = read('grades.jsonl');
const marked = grades.filter((g) => g.disputed).map((g) => g.key); if (marked.some((k) => !OTHER[k])) throw new Error('есть спорный случай без второго решения');
const keys = Object.keys(OTHER);
const solve = (on) => {
  const a = answers.map((r) => (on.has(r.key) && OTHER[r.key].cites ? { ...r, text: r.text.replace(/`(\[\d\])`/g, '$1') } : r));
  const g = grades.map((x) => { if (!on.has(x.key)) return x; const { cites, ...change } = OTHER[x.key]; return { ...x, ...change }; });
  const s = Object.fromEntries(Object.entries(join(questions, a, g)).map(([m, list]) => [m, summarize(list)])); const c = choose(s);
  return { model: c.model, stop: c.stop.length, solved: [s.gptoss.solved.length, s.gemma.solved.length], unsupported: [s.gptoss.outcomes.unsupported, s.gemma.outcomes.unsupported] };
};
for (const k of [null, ...keys]) { const r = solve(new Set(k ? [k] : [])); const a = answers.find((x) => x.key === k); console.log(k ? `${a.id} ${k} ${a.model}` : 'как оценено', JSON.stringify(r)); }
const all = Array.from({ length: 2 ** keys.length }, (_, bits) => { const on = new Set(keys.filter((_, i) => bits & (1 << i))); return { on, ...solve(on) }; });
const other = all.filter((r) => r.model === 'gptoss'); const least = Math.min(...other.map((r) => r.on.size));
console.log(`сочетаний ${all.length}: gemma ${all.length - other.length}, gpt-oss ${other.length}`);
for (const r of other.filter((x) => x.on.size === least)) console.log('gpt-oss остаётся уже при:', [...r.on].join(', '), JSON.stringify(r.solved), 'остановка', r.stop);
