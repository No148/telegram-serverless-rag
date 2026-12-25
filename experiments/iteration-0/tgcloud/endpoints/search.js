// Шаг 7.2. Полный поиск, один запрос на запуск. Без ver ищет в активной версии.
import { search } from '../lib/hybrid.js';
import { now } from '../lib/clock.js';
import { requireOwner } from '../lib/requests.js';

export const CHOSEN = ['f32', 1024, 'blk'];

export default async function ({ i = 0, ver }, ctx) {
  const start = await now();
  await requireOwner(ctx);
  const { ver: used, right, found, ms } = await search({ i: Number(i) || 0, cfg: CHOSEN, ver: ver ? Number(ver) : undefined });
  return { start, end: await now(), ver: used, right, found, parts: [ms.prep, ms.bm25, ms.read, ms.cos, ms.rrf, ms.docs, ms.total] };
}
