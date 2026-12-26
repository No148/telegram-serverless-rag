// Время этапов последних вопросов: npx tgcloud run tasks/log. Текстов вопросов и ответов в журнале нет.
import { kv } from 'sdk';

export default async function ({ last = 20 }) {
  const all = []; let cursor;
  do { const page = await kv.entries({ prefix: 'log:', limit: 100, ...(cursor && { cursor }) }); all.push(...page.entries); cursor = page.cursor; } while (cursor);
  const byId = new Map(); for (const [key, value] of all) { const [, id, step] = key.split(':'); byId.set(id, { ...byId.get(id), id, [step]: value }); }
  return [...byId.values()].sort((a, b) => a.id - b.id).slice(-last);
}
