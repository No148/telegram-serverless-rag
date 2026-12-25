// Контрольный endpoint: ничего не ищет, возвращает ответ заданного размера.
import { now } from '../lib/clock.js';
import { requireOwner } from '../lib/requests.js';

export default async function ({ size = 2000 }, ctx) {
  const start = await now();
  await requireOwner(ctx);
  const body = 'x'.repeat(Math.min(Math.max(0, Number(size) || 0), 100000));
  return { start, end: await now(), body };
}
