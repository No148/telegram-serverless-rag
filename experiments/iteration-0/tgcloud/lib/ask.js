// Итерации 2 и 3. Поиск по тексту вопроса в версии с настоящими векторами: эмбеддинг, BM25, близость, разделы, RRF.
// Возвращает списки BM25 и dense и объединённый hybrid. Без вектора вопроса dense и hybrid равны null.
import { db } from 'sdk';
import { KEY, READS, bm25, nearest, readVectors } from './hybrid.js';
import { tokenize } from './bm25.js';
import { embedKind } from './embed.js';
import { normalize } from './embed_request.js';
import { CFG } from './real_vectors.js';
import { fuseSections } from './rrf.js';
import { sectionOf, toSections } from './sections.js';
import { now, withDeadline } from './clock.js';

const SPACE = 'r1'; const TEXTS = 5;
export const EMBED_MS = 1500; export const QUESTIONS = 20;
const refuse = (text, code) => { throw Object.assign(new Error(text), { code }); };

/** body отдаёт текст любого прочитанного фрагмента: первым в hybrid может стать раздел, который не вошёл ни в одну пятёрку. */
async function describe(ranked, v) {
  if (!ranked.length) return { list: [], texts: [], body: () => undefined, right: true };
  // Версию и номер берём из полей строки, а не из ключа: так видна подмена
  const rows = new Map((await db.values(`SELECT id, ver, num, chunk_id, body FROM r1_docs WHERE id IN (${ranked.map(([id]) => v * KEY + id).join(',')})`)).map(([, ver, num, chunkId, body]) => [num, { ver, section: sectionOf(chunkId), body }]));
  const right = ranked.every(([id]) => rows.get(id)?.ver === v && rows.get(id).body);
  const list = toSections(ranked.filter(([id]) => rows.has(id)), (id) => rows.get(id).section);
  const body = (id) => rows.get(id)?.body;
  return { list, texts: list.slice(0, TEXTS).map(([, , id]) => body(id)), body, right };
}

/** question: текст вопроса. num: номер сохранённого вопроса вместо текста. saved: взять его сохранённый вектор, модель не вызывать.
 *  Без ver версию и модель один раз читаем вместе с активной. Этапы идут последовательно, время каждого видно отдельно. */
export async function ask({ question, num, saved = false, ver, deadline = EMBED_MS, reads = READS }) {
  const t0 = await now();
  const p = { ':q': num ?? 0 }; if (ver) p[':v'] = ver;
  const [m] = await db.values(`SELECT m.ver, m.n, m.total, s.status, e.model, q.question, q.v FROM r1_meta m JOIN r1_versions s ON s.ver = m.ver LEFT JOIN r1_vectors e ON e.ver = m.ver
    LEFT JOIN r1_questions q ON q.ver = m.ver AND q.num = :q WHERE m.ver = ${ver ? ':v' : '(SELECT ver FROM r1_active WHERE id = 1)'}`, p);
  if (!m) refuse(ver ? `версии ${ver} нет` : 'активная версия не выбрана', 'NO_VERSION');
  const [v, n, total, status, model, stored, vector] = m;
  if (status !== 'ready') refuse(`версия ${v} не готова`, 'NO_VERSION');
  if (!model) refuse(`в версии ${v} искусственные векторы, по вопросу в ней искать нельзя`, 'WRONG_KIND');
  const text = question ?? stored; if (typeof text !== 'string' || !text.trim()) refuse('нужен текст вопроса', 'NO_QUESTION');
  if (saved && (question !== undefined || !vector)) refuse('сохранённого вектора этого вопроса нет', 'NO_QUESTION');
  const words = [...new Set(tokenize(text))];

  const t1 = await now(); let q = null; let state = 'saved'; let error;
  if (saved) q = new Float32Array(new Uint8Array(vector).buffer);
  else {
    const r = await withDeadline(embedKind(model, 'query', [text]), deadline);
    if (r.value) { q = normalize(r.value[0]); state = 'ok'; } else { state = r.timeout ? 'timeout' : 'error'; error = r.error && String(r.error.message).slice(0, 120); }
  }
  const t2 = await now(); const lex = words.length ? await bm25(v, words, { n, total }, SPACE) : [];
  const t3 = await now(); const left = await describe(lex, v);
  const t4 = await now(); const ms = { prep: t1 - t0, embed: t2 - t1, bm25: t3 - t2, lexDocs: t4 - t3, read: 0, cos: 0, denseDocs: 0, rrf: 0 };
  let dense = null; let hybrid = null; let shown = []; let right = left.right; let t = t4;
  if (q) {
    const parts = await readVectors(v, n, CFG, reads, SPACE);
    const t5 = await now(); const near = nearest(parts, v, n, CFG, q);
    const t6 = await now(); dense = await describe(near.ids.map((id, i) => [id, near.scores[i]]), v);
    const t7 = await now(); right &&= dense.right && near.seen === n && dense.list.length > 0;
    hybrid = fuseSections(left.list, dense.list); shown = hybrid.slice(0, TEXTS).map(({ chunk }) => left.body(chunk) ?? dense.body(chunk));
    t = await now();
    Object.assign(ms, { read: t5 - t4, cos: t6 - t5, denseDocs: t7 - t6, rrf: t - t7 });
  }
  ms.total = t - t0;
  return { ver: v, model, embed: state, error, note: q ? undefined : 'поиска по смыслу не было', right, bm25: left.list, dense: dense && dense.list, hybrid, texts: { bm25: left.texts, dense: dense ? dense.texts : [], hybrid: shown }, ms };
}
