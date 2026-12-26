// Итерация 1. Проверка подготовленной версии без Mini App. Тексты не возвращает. Замером endpoint не считается.
import { search } from '../lib/real.js';

export default async function ({ ver, per = 10, n = 0 }) {
  const rows = []; let right = 0; let emptyLex = 0;
  for (let k = 0; k < per; k++) {
    const r = await search({ i: n * per + k, ver }); right += r.right; emptyLex += r.lex === 0;
    rows.push([r.ms.prep, r.ms.bm25, r.ms.read, r.ms.cos, r.ms.rrf, r.ms.docs, r.ms.total]);
  }
  return { ver, right, emptyLex, rows };
}
