// Сколько мегабайт BLOB вмещает база сверх того, что уже лежит. Своя таблица, в конце удаляется.
import { db } from 'sdk';
import { now } from '../lib/clock.js';
export default async function ({ action, count = 20 }) {
  if (action === 'drop') { await db.run('DROP TABLE IF EXISTS x7_fill'); return {}; }
  await db.run('CREATE TABLE IF NOT EXISTS x7_fill (id INTEGER PRIMARY KEY, v BLOB)');
  const v = new Uint8Array(1e6).fill(7); const t = await now(); let done = 0; let error;
  for (; done < count; done++) try { await db.run('INSERT INTO x7_fill (v) VALUES (:v)', { ':v': v }); } catch (e) { error = e.message; break; }
  return { done, error, rows: (await db.get('SELECT count(*) AS n FROM x7_fill')).n, ms: (await now()) - t };
}
