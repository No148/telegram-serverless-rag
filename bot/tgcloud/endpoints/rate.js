// Mini App: оценить ответ. good: true или false.
import { rate } from '../lib/rate.js';

// Пользователя подтверждает платформа: с неверной подписью Telegram этот код не запускается
export default ({ id, good }, ctx) => rate({ user: ctx.initData.user.id, id, good });
