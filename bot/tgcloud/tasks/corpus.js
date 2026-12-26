// Загрузка корпуса по шагам. Запускает scripts/import.mjs, который не пишет тексты в журнал.
import { ACTIONS } from '../lib/corpus.js';

export default async function ({ action, ...input }) {
  if (!Object.hasOwn(ACTIONS, action ?? '')) throw new Error(`неизвестное действие ${action}`);
  return ACTIONS[action](input);
}
