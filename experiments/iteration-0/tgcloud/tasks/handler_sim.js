// Шаг 5. Запускает настоящий обработчик от имени владельца. Идентификатор чата
// берётся из kv и не попадает в результаты. Через run действует тот же предел 3 с.
import { kv } from 'sdk';
import handler from '../handlers/message.js';
import { now } from '../lib/clock.js';

export default async function ({ n, text }) {
  const t = await now();
  await handler({ chat: { id: await kv.get('owner') }, text }, { update: { update_id: `sim-${Date.now()}-${n}` } });
  return { ms: (await now()) - t };
}
