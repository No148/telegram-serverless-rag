// Шаг 3. FTS5: наличие, токенизаторы, порядок результатов. Таблицы x3_* временные.
import { db } from 'sdk';

const attempt = async (fn) => { try { return { ok: true, value: await fn() }; } catch (e) { return { ok: false, error: `${e?.name}: ${e?.message}` }; } };
const variants = {
  default: `tokenize = "unicode61"`,
  ident: `tokenize = "unicode61 tokenchars '_'"`,
  porter: `tokenize = "porter unicode61 tokenchars '_'"`,
  trigram: `tokenize = "trigram"`,
};

export default async function ({ docs, queries }) {
  const out = { version: await attempt(async () => (await db.get('SELECT sqlite_version() AS v')).v), variants: {} };
  out.options = await attempt(async () => (await db.values('PRAGMA compile_options')).flat());
  for (const [name, opt] of Object.entries(variants)) {
    const t = `x3_fts_${name}`;
    await db.run(`DROP TABLE IF EXISTS ${t}`).catch(() => {});
    const v = (out.variants[name] = { create: await attempt(async () => { await db.run(`CREATE VIRTUAL TABLE ${t} USING fts5(title, body, ${opt})`); return true; }) });
    if (!v.create.ok) continue;
    v.insert = await attempt(async () => {
      for (const [id, title, body] of docs) await db.run(`INSERT INTO ${t}(rowid, title, body) VALUES (:i, :t, :b)`, { ':i': id, ':t': title, ':b': body });
      return docs.length;
    });
    v.search = {};
    for (const q of queries) {
      v.search[q] = await attempt(async () => (await db.values(`SELECT rowid, round(bm25(${t}, 2.0, 1.0), 6) FROM ${t} WHERE ${t} MATCH :q ORDER BY bm25(${t}, 2.0, 1.0), rowid`, { ':q': q })));
    }
    await db.run(`DROP TABLE ${t}`);
  }
  return out;
}
