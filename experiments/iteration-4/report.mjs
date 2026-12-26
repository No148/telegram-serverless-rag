// Таблицы и выбор модели из сохранённых ответов и оценок. Корпус и ключи не нужны.
//   node report.mjs --dev ../iteration-1/data/dev.jsonl --refusals data/dev-refusals.jsonl [--answers <файл>] [--grades <файл>]
import fs from 'node:fs';
import path from 'node:path';
import { args, isMain, loadQuestions } from '../iteration-2/data.mjs';
import { HERE, filesFrom } from './context.mjs';
import { RUNS, choose, needsGrade, summarize } from './metrics.mjs';

const TITLES = { gptoss: 'gpt-oss-20b', gemma: 'gemma-4-26b-a4b-it' };
const OUTCOMES = { solved: 'решено', incomplete: 'неполно', unsupported: 'без опоры', failed: 'сбой' };
const table = (head, rows) => [head, head.map((_, i) => (i ? '---:' : '---')), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
const jsonl = (file) => fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));

/** Останавливается, если не хватает попытки или оценки, есть лишняя или повторная. */
export function join(questions, answers, grades) {
  const byKey = new Map(grades.map((g) => [g.key, g])); if (byKey.size !== grades.length) throw new Error('оценка повторяется');
  const byId = new Map(questions.map((q) => [q.id, q])); const need = new Set(answers.filter(needsGrade).map((a) => a.key));
  const extra = grades.filter((g) => !need.has(g.key)); if (extra.length) throw new Error(`лишние оценки: ${extra.map((g) => g.key).join(', ')}`);
  const missing = [...need].filter((k) => !byKey.has(k)); if (missing.length) throw new Error(`нет оценок: ${missing.length}`);
  if (new Set(answers.map((a) => a.key)).size !== answers.length) throw new Error('попытка повторяется');
  return Object.fromEntries(Object.keys(TITLES).map((model) => {
    const own = answers.filter((a) => a.model === model);
    if (own.length !== questions.length * RUNS) throw new Error(`${model}: попыток ${own.length}, нужно ${questions.length * RUNS}`);
    return [model, own.map((row) => {
      const question = byId.get(row.id) ?? (() => { throw new Error(`неизвестный вопрос ${row.id}`); })(); const known = new Set(row.sources.flatMap((s) => s.covers));
      return { question, row, grade: byKey.get(row.key), full: question.action === 'answer' && question.facts.every((_, i) => known.has(i)) };
    })];
  }));
}
export function report(questions, answers, grades) {
  const attempts = join(questions, answers, grades); const names = Object.keys(TITLES); const s = Object.fromEntries(names.map((m) => [m, summarize(attempts[m])]));
  const ask = questions.filter((q) => q.action === 'answer').length; const full = attempts.gptoss.filter((a) => a.full && a.row.run === 1).length; const one = (x) => x.toFixed(1).replace('.', ',');
  const row = (title, f) => [title, ...names.map((m) => f(s[m]))]; const verdict = choose(s);
  return [
    '## Модели', table(['Показатель', ...names.map((m) => TITLES[m])], [
      row(`Решено в обоих прогонах, из ${ask}, возможно ${full}`, (x) => x.solved.length), row(`Верный отказ в обоих прогонах, из ${questions.length - ask}`, (x) => x.refusals.length),
      ...Object.entries(OUTCOMES).map(([k, t]) => row(`Попыток «${t}», из ${s.gptoss.attempts}`, (x) => x.outcomes[k])),
      row('Ложных отказов, попыток', (x) => x.falseRefusals), row('Вызов модели, мс, p50 / p95', (x) => `${x.p50} / ${x.p95}`),
      row('Вместе с повторами и паузами, мс, p50 / p95 / наибольшее', (x) => `${x.total.p50} / ${x.total.p95} / ${x.total.max}`), row('Ответов с повторами', (x) => x.repeated),
      row('Нейронов на ответ, среднее / наибольшее', (x) => (x.neurons ? `${one(x.neurons.mean)} / ${one(x.neurons.max)}` : 'нет')),
      row('Нарушения формата', (x) => Object.entries(x.format).map(([k, n]) => `${k}: ${n}`).join(', ') || 'нет'),
    ]),
    '## По вопросам', table(['Вопрос', ...names.map((m) => TITLES[m])], questions.map((q) => [q.id, ...names.map((m) => s[m].byId[q.id].map((o) => OUTCOMES[o]).join(', '))])),
    '## Выбор', table(['Условие для gemma', 'Выполнено'], Object.entries(verdict.conditions).map(([k, v]) => [k, v ? 'да' : 'нет'])),
    `Модель по правилу: **${TITLES[verdict.model]}**. ${verdict.stop.length ? `**Остановка:** ${verdict.stop.join(', ')}.` : 'Пороги остановки не нарушены.'}`,
  ].join('\n\n') + '\n';
}
if (isMain(import.meta.url)) {
  const a = args(); const questions = filesFrom(a).flatMap((f) => loadQuestions(f).questions); const file = (name) => path.join(HERE, 'results/dev', name);
  console.log(report(questions, jsonl(a.answers ?? file('answers.jsonl')).slice(1), jsonl(a.grades ?? file('grades.jsonl'))));
}
