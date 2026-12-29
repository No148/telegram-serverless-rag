// Сколько имён из сохранённых ответов отметила бы проверка бота: node names.mjs. Без сети, нужен локальный local/grade.jsonl.
// Печатает только числа, ID и сами имена, без вопросов и ответов.
import fs from 'node:fs';
import { unknownNames } from '../../bot/tgcloud/lib/reply.js';

const rows = fs.readFileSync(new URL('./local/grade.jsonl', import.meta.url), 'utf8').trim().split('\n').map(JSON.parse);
const names = (text) => [...text.matchAll(/`+([^`\n]+)`+/g)].flatMap((m) => m[1].match(/[A-Za-z_]\w*/g) ?? []).filter((x) => /_|[a-z][A-Z]/.test(x));
const flagged = rows.map((r) => [r.id, unknownNames(r.answer, [r.question, ...r.sources.map((s) => s.text)])]).filter(([, list]) => list.length);
console.log(`Ответов ${rows.length}, составных имён в кавычках ${rows.reduce((n, r) => n + names(r.answer).length, 0)}, ответов с отметкой ${flagged.length}`);
for (const [id, list] of flagged) console.log(id, list.join(', '));
