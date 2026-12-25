// Сохраняет серию, которую измерила страница. Читаем её через tasks/step2_read с prefix "series:".
import { kv } from 'sdk';
import { requireOwner } from '../lib/requests.js';

export default async function ({ info, rows }, ctx) {
  await requireOwner(ctx);
  const id = `series:${Date.now()}`;
  await kv.set(id, { info, rows }, { ttl: 14 * 86400 });
  return { id, saved: rows.length };
}
