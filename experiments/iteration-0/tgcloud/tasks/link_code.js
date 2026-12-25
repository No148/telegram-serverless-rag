// Одноразовый код, которым владелец привязывает свой чат к проверкам.
import { api, kv } from 'sdk';

export default async function () {
  const code = crypto.randomUUID().replaceAll('-', '');
  await kv.set('link', code, { ttl: 3600 });
  return { link: `https://t.me/${(await api.getMe()).username}?start=${code}` };
}
