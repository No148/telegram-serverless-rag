// Вопросы, итоги, оценки и расход по суткам UTC: npx tgcloud run tasks/stats "{days:7}". По умолчанию трое суток.
import { daily } from '../lib/stats.js';

export default (input) => daily(input?.days ?? 3);
