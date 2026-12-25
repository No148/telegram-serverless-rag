// Шаг 5. Запускает настоящий обработчик от имени владельца. Идентификатор чата
// берётся из kv и не попадает в результаты. Через run действует тот же предел 3 с.
import { kv } from 'sdk';
import handler from '../handlers/message.js';
import { now } from '../lib/clock.js';

export default async function ({ n, text }) {
  const t = await now();
  const id = await kv.get('owner');
  await handler({ chat: { id, type: 'private' }, from: { id }, text }, { update: { update_id: `sim-${Date.now()}-${n}` } });
  return { ms: (await now()) - t };
}
