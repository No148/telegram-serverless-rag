// Список для слепой оценки: ответы без названий моделей и номеров прогонов, порядок задаёт ключ.
//   node blind.mjs --dev ../iteration-1/data/dev.jsonl --refusals data/dev-refusals.jsonl
// Пишет local/blind.jsonl. Оценки складываем в results/dev/grades.jsonl: { key, facts, unsupported, refused, note?, owner? }.
import fs from 'node:fs';
import path from 'node:path';
import { parseReply } from '../../bot/tgcloud/lib/reply.js';
import { args, isMain } from '../iteration-2/data.mjs';
import { HERE, filesFrom, load } from './context.mjs';
import { needsGrade } from './metrics.mjs';
import { ANSWERS } from './run.mjs';

export function blindRows(items, answers) {
  const byId = new Map(items.map((x) => [x.question.id, x]));
  return answers.filter(needsGrade).sort((a, b) => (a.key < b.key ? -1 : 1)).map((a) => {
    const { question: q, sources } = byId.get(a.id); const { status, text } = parseReply(a.text, sources.length);
    return { key: a.key, id: q.id, question: q.question, ...(q.action === 'answer' ? { facts: q.facts.map((f) => f.fact) } : { reason: q.reason, boundary: q.boundary }), status, answer: text, sources: sources.map(({ n, section, text: body }) => ({ n, section, text: body })) };
  });
}
if (isMain(import.meta.url)) {
  const { items } = load(filesFrom(args())); const answers = fs.readFileSync(ANSWERS, 'utf8').trim().split('\n').slice(1).map((l) => JSON.parse(l));
  const rows = blindRows(items, answers); fs.writeFileSync(path.join(HERE, 'local/blind.jsonl'), rows.map((r) => JSON.stringify(r) + '\n').join(''));
  console.log(`ответов на оценку ${rows.length}, без текста ${answers.length - rows.length}`);
}
