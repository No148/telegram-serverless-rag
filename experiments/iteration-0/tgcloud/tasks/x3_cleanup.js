// Шаг 3. Удаляет временные таблицы x3_*, больше ничего не трогает.
import { db } from 'sdk';
const list = () => db.values("SELECT name FROM sqlite_master WHERE type = 'table'");
export default async function ({ apply = false }) {
  const before = (await list()).flat();
  if (apply) for (const t of before.filter((n) => /^x3_[a-z0-9_]+$/.test(n))) await db.run(`DROP TABLE ${t}`);
  return { before, after: (await list()).flat() };
}
