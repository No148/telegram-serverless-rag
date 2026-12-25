// Одноразовая ссылка. owner привязывает чат владельца, guest даёт второму аккаунту
// кнопку на последний запрос владельца, чтобы проверить отказ в доступе.
import { api, kv } from 'sdk';

export default async function ({ kind = 'owner' }) {
  const code = crypto.randomUUID().replaceAll('-', '');
  await kv.set(kind === 'guest' ? 'guest' : 'link', code, { ttl: 24 * 3600 });
  return { link: `https://t.me/${(await api.getMe()).username}?start=${kind === 'guest' ? 'guest_' : ''}${code}` };
}
