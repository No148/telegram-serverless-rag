// Шаг 3. Что разрешает база.
import { db } from 'sdk';

export default async function () {
  const tests = {
    fts4: ['CREATE VIRTUAL TABLE x3_v4 USING fts4(a)', 'DROP TABLE x3_v4'],
    rtree: ['CREATE VIRTUAL TABLE x3_vr USING rtree(id, a, b)', 'DROP TABLE x3_vr'],
    jsonEach: ["SELECT count(*) AS n FROM json_each('[1,2,3]')"],
    ln: ['SELECT ln(2.0) AS v'],
    transaction: ['BEGIN', 'COMMIT'],
    withoutRowid: ['CREATE TABLE x3_wr (a TEXT, b INTEGER, PRIMARY KEY (a, b)) WITHOUT ROWID', 'DROP TABLE x3_wr'],
    tempTable: ['CREATE TEMP TABLE x3_t (a)', 'DROP TABLE x3_t'],
    pageCount: ['PRAGMA page_count'],
    dbstat: ['SELECT sum(pgsize) AS v FROM dbstat'],
    explain: ['EXPLAIN QUERY PLAN SELECT 1'],
    window: ['SELECT row_number() OVER () AS v'],
    substrBlob: ["SELECT length(substr(zeroblob(1000), 1, 10)) AS v"],
  };
  const out = {};
  for (const [k, stmts] of Object.entries(tests)) {
    try { let r; for (const s of stmts) { const q = await db.all(s); r ??= q; } out[k] = r?.[0] ?? 'ok'; }
    catch (e) { out[k] = `НЕТ: ${e.message}`; }
  }
  return out;
}
