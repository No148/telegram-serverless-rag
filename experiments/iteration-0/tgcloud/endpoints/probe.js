// Итерация 5.1. Принимает отчёты страницы storage/ и создаёт уже истёкший запрос.
// Читаем отчёты через tasks/step2_read с prefix "probe:". ID пользователя не сохраняем, только роль.
import { kv, EndpointError } from 'sdk';
import { createRequest, requireUser } from '../lib/requests.js';

const PER_DAY = 300; const MAX_CHARS = 8000; // второй аккаунт тоже пишет сюда, поэтому объём ограничен

export default async function ({ action, report }, ctx) {
  const userId = requireUser(ctx);
  if ((await kv.incr('probe-count', 1, { ttl: 86400 })) > PER_DAY) throw new EndpointError('Дневной предел отчётов исчерпан.', { code: 'LIMIT' });
  if (action === 'expired') return { id: await createRequest({ userId, question: 'Проверка истёкшего запроса', found: [], visibleMs: 1 }) };
  if (!report || JSON.stringify(report).length > MAX_CHARS) throw new EndpointError('Отчёт пустой или слишком длинный.', { code: 'BAD_REPORT' });
  const role = userId === (await kv.get('owner')) ? 'owner' : 'guest';
  const id = `probe:${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  await kv.set(id, { role, report }, { ttl: 14 * 86400 });
  return { id };
}
