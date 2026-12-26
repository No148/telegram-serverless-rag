// Таблицы из сохранённых списков и разметки. Корпус, векторы и ключи не нужны.
//   node report.mjs --dev <файл разметки> [--translation <файл>] [--runs <папка>]
import fs from 'node:fs';
import path from 'node:path';
import { HERE, args, isMain, loadQuestions } from './data.mjs';
import { chooseModel, overlap, summarize } from './metrics.mjs';

const TITLES = { bm25: 'BM25', bge: 'Dense, bge-m3', qwen: 'Dense, qwen3-embedding-0.6b' };
const num = (x, digits = 3) => x.toFixed(digits).replace('.', ',');
const table = (head, rows) => [head, head.map((_, i) => (i ? '---:' : '---')), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');

export function parseRun(text, set) {
  const [head, ...rows] = text.trim().split('\n').map((l) => JSON.parse(l));
  if (head.labels !== set.labelsSha || head.translation !== (set.translationSha ?? null)) throw new Error(`${head.method}: прогон сделан на других вопросах`);
  if (JSON.stringify(rows.map((r) => r.id)) !== JSON.stringify(set.questions.map((q) => q.id))) throw new Error(`${head.method}: набор вопросов не совпал`);
  return { head, rows };
}
export function report(set, runs) {
  const names = Object.keys(TITLES).filter((m) => runs[m]); const sums = Object.fromEntries(names.map((m) => [m, summarize(set.questions, runs[m].rows)]));
  const first = sums[names[0]]; const out = []; const lang = (s, l) => s.lang[l]?.hit5 ?? '–';
  out.push(`## Набор ${set.name}`, table(['Метод', `Hit@5, из ${first.n}`, 'MRR@10', `Hit@20, из ${first.n}`, `Все факты @5, из ${first.n}`, `RU, из ${first.lang.ru?.n ?? 0}`, `EN, из ${first.lang.en?.n ?? 0}`],
    names.map((m) => { const s = sums[m]; return [TITLES[m], s.hit5, num(s.mrr10), s.hit20, s.all5, lang(s, 'ru'), lang(s, 'en')]; })));
  const types = Object.keys(first.type);
  out.push('### Hit@5 по типам', table(['Метод', ...types.map((t) => `${t}, из ${first.type[t].n}`), `два факта целиком, из ${first.many.n}`], names.map((m) => [TITLES[m], ...types.map((t) => sums[m].type[t].hit5), sums[m].many.all5])));
  out.push('### Место первого подходящего раздела', table(['Вопрос', 'Язык', 'Тип', ...names.map((m) => TITLES[m])], first.scored.map((r, i) => [r.id, r.lang, r.type, ...names.map((m) => sums[m].scored[i].place ?? 'нет')])));
  const refusals = set.questions.filter((q) => q.action === 'refuse');
  if (refusals.length) out.push('### Лучший балл у вопросов без ответа', table(['Вопрос', ...names.map((m) => TITLES[m])], refusals.map((q) => [q.id, ...names.map((m) => { const t = runs[m].rows.find((r) => r.id === q.id).top[0]; return t ? `${num(t[1])} ${t[0]}` : 'пусто'; })])));
  if (sums.bge && sums.qwen) {
    const model = chooseModel({ bge: sums.bge.hit5, qwen: sums.qwen.hit5 });
    out.push(`Модель по правилу: **${model}** (Hit@5: bge ${sums.bge.hit5}, qwen ${sums.qwen.hit5}).`);
    if (sums.bm25) for (const key of ['hit5', 'hit20']) {
      const o = overlap(sums.bm25, sums[model], key); const cell = (l) => `${l.length}${l.length ? `: ${l.map((id) => id.slice(4)).join(', ')}` : ''}`;
      out.push(`### Пересечение BM25 и ${model}, ${key === 'hit5' ? 'Hit@5' : 'Hit@20'}`, table(['Оба', 'Только BM25', 'Только dense', 'Ни один'], [[cell(o.both), cell(o.onlyA), cell(o.onlyB), cell(o.none)]]));
    }
  }
  out.push('### Разделов из первых фрагментов, минимум по вопросам', table(['Метод', '50', '100', '200', 'Меньше 20 при 50 фрагментах, хотя список длиннее'], names.map((m) => {
    const rows = runs[m].rows; const min = (d) => Math.min(...rows.filter((r) => r.chunks).map((r) => r.sectionsAt[d]));
    return [TITLES[m], min(50), min(100), min(200), rows.filter((r) => r.sectionsAt[50] < Math.min(20, r.sections)).map((r) => r.id).join(', ') || 'нет'];
  })));
  return out.join('\n\n') + '\n';
}

if (isMain(import.meta.url)) {
  const a = args(); const set = loadQuestions(a.dev, a.translation); const dir = a.runs ?? path.join(HERE, 'results', set.name);
  const runs = {};
  for (const m of Object.keys(TITLES)) { const f = path.join(dir, `${m}.jsonl`); if (fs.existsSync(f)) runs[m] = parseRun(fs.readFileSync(f, 'utf8'), set); }
  if (!Object.keys(runs).length) throw new Error('прогонов нет');
  process.stdout.write(report(set, runs));
}
