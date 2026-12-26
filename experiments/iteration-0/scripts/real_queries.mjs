// Итерация 1. Создаёт tgcloud/lib/real_queries.js: 100 нагрузочных запросов из слов корпуса.
//   node scripts/real_queries.mjs <corpus_id> [seed]
// Это случайные наборы слов, а не вопросы. Идентификаторы из отладочных вопросов исключены.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokenize } from '../tgcloud/lib/bm25.js';
import { rng } from '../tgcloud/lib/synth.js';

process.chdir(path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const [corpus, seed = '42'] = process.argv.slice(2);
const jsonl = (file) => fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const df = new Map();
for (const c of jsonl(`../iteration-1/local/builds/${corpus}/chunks.jsonl`)) for (const w of new Set(tokenize(c.text))) df.set(w, (df.get(w) ?? 0) + 1);
const known = new Set(jsonl('../iteration-1/data/dev.jsonl').flatMap((r) => [...tokenize(r.question), ...r.facts.flatMap((f) => tokenize(f.fact))]));
const sorted = [...df].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
const words = sorted.filter(([w]) => /^[a-z]{2,}$/.test(w)).slice(0, 1000);
const idents = sorted.filter(([w, n]) => w.includes('_') && /[a-z]/.test(w) && n > 1 && !known.has(w)).slice(0, 300);
const total = (list) => list.reduce((s, [, n]) => s + n, 0);
const [wordTotal, identTotal] = [total(words), total(idents)];
export function make(from) {
  const r = rng(from);
  const pick = (list, sum) => { let u = r() * sum; for (const [w, n] of list) if ((u -= n) < 0) return w; return list.at(-1)[0]; };
  return Array.from({ length: 100 }, (_, i) => {
    const q = Array.from({ length: 4 + Math.floor(r() * 5) }, () => pick(words, wordTotal)); // частые слова выпадают чаще
    if (i % 3 === 0) q.push(pick(idents, identTotal));
    return [...new Set(q)];
  });
}
const queries = make(Number(seed));
fs.writeFileSync('tgcloud/lib/real_queries.js', `// Создано scripts/real_queries.mjs, seed ${seed}. Нагрузочные наборы слов, качество поиска по ним не оцениваем.\nexport const QUERIES = [\n${queries.map((q) => `  ${JSON.stringify(q)},`).join('\n')}\n];\n`);
console.log(`запросов ${queries.length}, с идентификатором ${queries.filter((q) => q.some((w) => w.includes('_'))).length}`);
