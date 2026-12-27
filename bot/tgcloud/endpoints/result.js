// Mini App: прочитать ответ по ID вопроса. Поиск и модель не запускает. Без ID страница узнаёт, открыт ли доступ.
import { result } from '../lib/question.js';

// Пользователя подтверждает платформа: с неверной подписью Telegram этот код не запускается
export default ({ id }, ctx) => result({ user: ctx.initData.user.id, id });
