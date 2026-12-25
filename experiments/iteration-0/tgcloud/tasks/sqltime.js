// Шаг 2. Лимит SQLite: на один запрос или на запуск, складывается ли с временем JS.
import { db } from 'sdk';

export default async function ({ rows, repeat = 1, jsIterations = 0, detail = true }) {
  const begin = Date.now();
  let x = 1;
  for (let i = 0; i < jsIterations; i++) x = (Math.imul(x, 1664525) + 1013904223) | 0;
  const parts = [];
  for (let i = 0; i < repeat; i++) {
    const t = Date.now();
    await db.get(`WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < ${Number(rows)}) SELECT sum(x) AS s FROM c`);
    parts.push(Date.now() - t);
  }
  return { rows, repeat, jsIterations, x: x & 1, parts: detail ? parts : undefined, total: Date.now() - begin };
}
