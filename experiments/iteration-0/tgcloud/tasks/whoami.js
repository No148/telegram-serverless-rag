// Проверка связи: код исполняется на платформе и видит Bot API.
import { api } from 'sdk';

export default async function () {
  const me = await api.getMe();
  return { id: me.id, username: me.username, name: me.first_name };
}
