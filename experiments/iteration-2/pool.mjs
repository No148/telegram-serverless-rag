// Слепой список для проверки разметки: первые пятёрки всех методов без названий методов и мест.
//   node pool.mjs --dev <файл разметки>
// Порядок задаёт хеш, а не выдача. Разделы, которые уже есть в evidence, не показываем. Тексты остаются в local.
import fs from 'node:fs';
import path from 'node:path';
import { BUILD, HERE, args, loadQuestions, sha } from './data.mjs';
import { evidence } from './metrics.mjs';
import { parseRun } from './report.mjs';

const set = loadQuestions(args().dev);
const sections = new Map(fs.readFileSync(path.join(BUILD, 'sections.jsonl'), 'utf8').trimEnd().split('\n').map((l) => JSON.parse(l)).map((s) => [s.section_id, s]));
const runs = ['bm25', 'bge', 'qwen'].map((m) => parseRun(fs.readFileSync(path.join(HERE, 'results', set.name, `${m}.jsonl`), 'utf8'), set));
const text = (s) => [s.title_path.join(' > '), ...s.blocks.map((b, i) => b.rows ? [`[${i}] ${(b.columns ?? []).join(' | ')}`, ...b.rows.map((r, k) => `[${i}.${k}] ${Array.isArray(r) ? r.join(' | ') : JSON.stringify(r)}`)].join('\n') : `[${i}] ${b.text}`)].join('\n');
const out = [];
for (const q of set.questions.filter((x) => x.action === 'answer')) {
  const known = new Set(evidence(q));
  const found = [...new Set(runs.flatMap((r) => r.rows.find((x) => x.id === q.id).top.slice(0, 5).map((t) => t[0])))].filter((s) => !known.has(s));
  found.sort((x, y) => (sha(q.id + x) < sha(q.id + y) ? -1 : 1));
  out.push({ id: q.id, question: q.question, facts: q.facts.map((f) => f.fact), sections: found.map((s) => ({ section_id: s, text: text(sections.get(s)) })) });
}
fs.writeFileSync(path.join(HERE, 'local/pool.json'), JSON.stringify(out, null, 1));
console.log(`вопросов ${out.length}, разделов на проверку ${out.reduce((s, q) => s + q.sections.length, 0)}`);
