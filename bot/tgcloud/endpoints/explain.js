// Mini App: разбор поиска по ID вопроса. Модель не запускает.
import { explain } from '../lib/explain.js';

// Пользователя подтверждает платформа: с неверной подписью Telegram этот код не запускается
export default ({ id }, ctx) => explain({ user: ctx.initData.user.id, id });
