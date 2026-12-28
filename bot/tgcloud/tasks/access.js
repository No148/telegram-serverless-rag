// Доступ к боту, действует сразу и без выкладки.
//   npx tgcloud run tasks/access                          показать режим и число гостей
//   npx tgcloud run tasks/access "{mode:'public'}"        owner, list или public
//   npx tgcloud run tasks/access "{add:123456789}"        добавить гостя, remove убирает
import { access } from '../lib/access.js';

export default (input) => access(input ?? {});
