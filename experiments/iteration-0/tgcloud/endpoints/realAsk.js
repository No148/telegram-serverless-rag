// Итерации 2 и 3. Поиск по тексту вопроса или по номеру i сохранённого вопроса. Без ver ищет в активной версии.
import { EndpointError } from 'sdk';
import { QUESTIONS, ask } from '../lib/ask.js';
import { now } from '../lib/clock.js';
import { requireOwner } from '../lib/requests.js';

export default async function ({ question, i = 0, saved = false, ver }, ctx) {
  const start = await now();
  await requireOwner(ctx);
  let r;
  try { r = await ask({ question: question === undefined ? undefined : String(question).slice(0, 1000), num: ((Number(i) || 0) % QUESTIONS) + 1, saved: saved === true, ver: ver ? Number(ver) : undefined }); }
  catch (e) { if (e.code) throw new EndpointError(e.message, { code: e.code }); throw e; }
  const { ms, ...rest } = r;
  // Общее время остаётся на восьмом месте: его читает отчёт итерации 2. RRF добавлен после него
  return { start, end: await now(), ...rest, parts: [ms.prep, ms.embed, ms.bm25, ms.lexDocs, ms.read, ms.cos, ms.denseDocs, ms.total, ms.rrf] };
}
