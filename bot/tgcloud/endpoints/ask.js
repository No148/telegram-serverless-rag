// Mini App: задать вопрос. key создаёт страница, повтор с ним новый вопрос не запускает. ui: язык интерфейса.
import { ask } from '../lib/question.js';

// Пользователя подтверждает платформа: с неверной подписью Telegram этот код не запускается
export default ({ key, text, ui }, ctx) => ask({ user: ctx.initData.user.id, channel: 'app', key, text, ui });
