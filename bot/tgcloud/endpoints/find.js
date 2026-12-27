// Mini App: найти вопрос по ключу отправки, если ответ с ID потерялся. Поиск и модель не запускает.
import { find } from '../lib/question.js';

// Пользователя подтверждает платформа: с неверной подписью Telegram этот код не запускается
export default ({ key }, ctx) => find({ user: ctx.initData.user.id, channel: 'app', key });
