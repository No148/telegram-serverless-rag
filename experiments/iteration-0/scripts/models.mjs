// Пробные ответы моделей с компьютера: node scripts/models.mjs <файл> <gemma|glm|gptoss,...> <сколько вопросов>
// Фрагменты берём из справочника SDK, это открытая документация Telegram.
import fs from 'node:fs';
import { generate } from '../tgcloud/lib/generate.js';
const [out, names, count = '1'] = process.argv.slice(2);
const doc = fs.readFileSync('docs/tgcloud-sdk.md', 'utf8').replace(/\r/g, '');
const chunks = []; for (let i = 0; i < doc.length; i += 1200) chunks.push(doc.slice(i, i + 1200));
const Q = [['Сколько задач можно поставить в очередь за один запуск?', 'at most 10 enqueues'], ['Что вернёт kv.get, если ключа нет?', '`null` for a miss'], ['Какой наибольший срок ttl у значения в kv?', '30 days'], ['Повторит ли платформа задачу, если она упала?', 'No automatic retries'], ['Как из endpoint вернуть понятную ошибку в Mini App?', "throw new EndpointError(description"],
  ['В каком часовом поясе работают расписания?', 'UTC only'], ['Что придёт в ответ на вызов endpoint без подписи?', 'valid init data gets `401`'], ['Как безопасно увеличить счётчик?', 'atomic counter'], ['Чем cache отличается от kv?', 'volatile'], ['Сколько стоит подписка Telegram Premium?', '']];
const words = (s) => new Set(s.toLowerCase().match(/[a-z_]{4,}/g) ?? []);
for (let i = 0; i < Number(count); i++) for (const name of names.split(',')) {
  const [question, mark] = Q[i % Q.length]; const at = mark ? Math.max(0, chunks.findIndex((c) => c.includes(mark))) : 3;
  const parts = [chunks[at], ...[5, 11, 17, 2].map((k) => chunks[(at + k) % chunks.length])]; // нужный фрагмент и четыре посторонних
  const rec = { at: new Date().toISOString(), via: 'компьютер', name, question, found: !mark || chunks[at].includes(mark) }; const t = performance.now();
  try { Object.assign(rec, await generate(fetch, name, question, parts)); } catch (e) { rec.error = e.message; }
  rec.ms = Math.round(performance.now() - t); fs.appendFileSync(`results/${out}.jsonl`, JSON.stringify(rec) + '\n');
  console.log(name, rec.ms, 'мс', rec.error ?? `вход ${rec.input} выход ${rec.output} рассуждений ${rec.reasoning} зн. ${rec.neurons} нейр. ${rec.finish} | ${rec.text.replace(/\s+/g, ' ').slice(0, 260)}`);
}
