// Время длинного ответа: node scripts/models_long.mjs <файл> <модели> <предел токенов> <сколько>
import fs from 'node:fs';
import { generate } from '../tgcloud/lib/generate.js';
const [out, names, max, count] = process.argv.slice(2);
const doc = fs.readFileSync('docs/tgcloud-sdk.md', 'utf8').replace(/\r/g, ''); const from = doc.indexOf('# Key-value stores');
const Q = ['Подробно опиши все методы kv и cache с примерами кода', 'Подробно расскажи про ошибки хранилищ и как их обрабатывать, с примерами', 'Составь полную памятку по ограничениям ключей, значений и ttl с пояснениями', 'Подробно объясни compareAndSwap и incr, приведи примеры и частые ошибки', 'Сравни cache и kv по всем пунктам и объясни, когда что выбирать, с примерами'];
await Promise.all(names.split(',').map(async (name) => { for (let i = 0; i < Number(count); i++) {
  const parts = Array.from({ length: 5 }, (_, k) => doc.slice(from + k * 1200, from + (k + 1) * 1200)); const rec = { at: new Date().toISOString(), via: 'компьютер', name, max: Number(max), question: Q[i % Q.length] }; const t = performance.now();
  try { Object.assign(rec, await generate(fetch, name, rec.question, parts, Number(max))); } catch (e) { rec.error = e.message; }
  rec.ms = Math.round(performance.now() - t); fs.appendFileSync(`results/${out}.jsonl`, JSON.stringify(rec) + '\n');
  console.log(name, max, rec.ms, 'мс', rec.error ?? `вход ${rec.input} выход ${rec.output} рассуждений ${rec.reasoning} ${rec.neurons} нейр. ${rec.finish} ${Math.round(rec.output / rec.ms * 1000)} ток/с`);
} }));
