// Шаг 6. Сохранённые запросы. Номера идут подряд и легко угадываются, поэтому
// доступ определяет только сверка владельца, а не секретность номера.
import { kv, EndpointError } from 'sdk';

const VISIBLE_MS = 24 * 3600 * 1000; // сколько разбор доступен автору
const KEEP_S = 7 * 86400;            // дольше храним, чтобы отличать истёкший запрос от чужого
const SITE = 'https://app9155181806.tgcloud.ai/';

export const pageUrl = (id) => `${SITE}?q=${id}`;

export async function createRequest({ userId, question, found, visibleMs = VISIBLE_MS }) {
  const id = await kv.incr('req-next'); const createdAt = Date.now();
  await kv.set(`req:${id}`, { id, userId, question, found, createdAt, expiresAt: createdAt + visibleMs }, { ttl: KEEP_S });
  return id;
}

const refuse = (code, text) => { throw new EndpointError(text, { code }); };

export function requireUser(ctx) {
  const id = ctx.initData?.user?.id;
  if (!id) refuse('NO_USER', 'Telegram не передал данные пользователя. Откройте страницу кнопкой под ответом бота.');
  return id;
}
/** Замеры доступны только владельцу бота. */
export async function requireOwner(ctx) {
  if (requireUser(ctx) !== (await kv.get('owner'))) refuse('OWNER_ONLY', 'Проверки доступны только владельцу бота.');
}
export async function readRequest(id, userId) {
  if (!Number.isSafeInteger(id) || id < 1) refuse('BAD_ID', 'Номер запроса должен быть целым числом больше нуля.');
  // Обычное чтение может отставать от записи, поэтому промах перепроверяем
  const r = (await kv.get(`req:${id}`)) ?? (await kv.get(`req:${id}`, { consistent: true }));
  if (!r) {
    if (id <= ((await kv.get('req-next')) ?? 0)) refuse('EXPIRED', `Срок хранения запроса №${id} истёк. Задайте вопрос боту ещё раз.`);
    refuse('NOT_FOUND', `Запроса №${id} не существует.`);
  }
  if (r.userId !== userId) refuse('FORBIDDEN', `Запрос №${id} принадлежит другому пользователю. Разбор видит только автор вопроса.`);
  if (r.expiresAt <= Date.now()) refuse('EXPIRED', `Срок хранения запроса №${id} истёк. Задайте вопрос боту ещё раз.`);
  const { userId: _, ...open } = r;
  return open;
}
