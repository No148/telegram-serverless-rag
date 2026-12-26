// Сторож ответа: доставляет его, если задача answer оборвалась. Ставит lib/question.js.
import { watch } from '../lib/question.js';

export default ({ id, after }) => watch(id, after);
