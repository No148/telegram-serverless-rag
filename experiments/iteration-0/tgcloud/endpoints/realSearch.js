// Итерация 1. Полный поиск по реальному корпусу. Без ver ищет в активной версии.
import { EndpointError } from 'sdk';
import { search } from '../lib/real.js';
import { now } from '../lib/clock.js';
import { requireOwner } from '../lib/requests.js';

export default async function ({ i = 0, ver }, ctx) {
  const start = await now();
  await requireOwner(ctx);
  let r;
  try { r = await search({ i: Number(i) || 0, ver: ver ? Number(ver) : undefined }); }
  catch (e) { if (/активная версия не выбрана/.test(e.message)) throw new EndpointError('Сначала включите версию корпуса.', { code: 'NO_VERSION' }); if (/настоящие векторы/.test(e.message)) throw new EndpointError(e.message, { code: 'WRONG_KIND' }); throw e; }
  const { ver: used, right, found, ms } = r;
  return { start, end: await now(), ver: used, right, found, parts: [ms.prep, ms.bm25, ms.read, ms.cos, ms.rrf, ms.docs, ms.total] };
}
