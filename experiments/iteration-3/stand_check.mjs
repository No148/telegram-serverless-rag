// Сверяет hybrid со стенда с rrf.jsonl, а списки BM25 и dense со списками итерации 2.
//   node stand_check.mjs <версия> saved|live --dev <файл разметки>
// Запускает tasks/r1_ask на платформе и пишет results/stand-<режим>.jsonl. Нужна локальная сборка корпуса для хешей текстов.
import fs from 'node:fs';
import path from 'node:path';
import { args, isMain, loadChunks, loadQuestions, sha } from '../iteration-2/data.mjs';
import { evidence } from '../iteration-2/metrics.mjs';
import { parseRun } from '../iteration-2/report.mjs';
import { compare, connect } from '../iteration-2/stand_check.mjs';
import { HERE } from './fuse.mjs';

export const loadRrf = (set) => parseRun(fs.readFileSync(path.join(HERE, 'results', set.name, 'rrf.jsonl'), 'utf8'), set).rows;
/** same: совпали разделы, порядок, места, фрагменты, баллы и хеши текстов пятёрки. same5: только порядок первой пятёрки. text(номер) возвращает текст фрагмента. */
export function compareHybrid(set, local, rows, text, eps = 1e-9) {
  const out = { total: set.questions.length, same: 0, same5: 0, diffs: [], hits: [] }; const hit = (h) => (h ? [h.place, h.chunk] : null);
  const key = (x) => JSON.stringify([x.section, x.chunk, hit(x.bm25), hit(x.dense)]);
  set.questions.forEach((q, i) => {
    const r = rows.find((x) => x.num === i + 1); const want = local[i].list; const got = r?.hybrid ?? []; const good = new Set(evidence(q));
    const lists = want.length === got.length && want.every((w, k) => key(w) === key(got[k]) && Math.abs(w.score - got[k].score) <= eps);
    const texts = JSON.stringify(r?.textSha) === JSON.stringify(want.slice(0, 5).map((w) => sha(text(w.chunk))));
    const five = (l) => l.slice(0, 5).map((x) => x.section); const same5 = !!r && JSON.stringify(five(want)) === JSON.stringify(five(got));
    out.same += lists && texts; out.same5 += same5;
    if (!lists || !texts || !same5) out.diffs.push({ id: q.id, lists, texts, same5, local: five(want), stand: five(got) });
    const found = (l) => five(l).some((s) => good.has(s)); if (q.action === 'answer' && found(want) !== found(got)) out.hits.push(q.id);
  });
  return out;
}

if (isMain(import.meta.url)) {
  const a = args(); const [ver, mode] = a._; if (!(Number(ver) > 0) || !['saved', 'live'].includes(mode)) throw new Error('нужны номер версии и saved или live');
  const set = loadQuestions(a.dev); const chunks = loadChunks(); const local = loadRrf(set); const call = await connect(); const rows = [];
  for (let num = 1; num <= set.questions.length; num++) rows.push({ num, id: set.questions[num - 1].id, ...(await call('tasks/r1_ask', { ver: Number(ver), num, saved: mode === 'saved' })) });
  const base = compare(set, 'bge', rows); const c = compareHybrid(set, local, rows, (n) => chunks[n - 1].text);
  const head = { kind: 'stand', mode, at: new Date().toISOString(), ver: Number(ver), labels: set.labelsSha, pairs: { same: base.same, same5: base.same5 }, hybrid: { same: c.same, same5: c.same5 } };
  fs.writeFileSync(path.join(HERE, 'results', `stand-${mode}.jsonl`), [head, ...rows].map((r) => JSON.stringify(r) + '\n').join(''));
  console.log(JSON.stringify({ ...head, embed: [...new Set(rows.map((r) => r.embed))], wrong: rows.filter((r) => !r.right).map((r) => r.id), hits: { pairs: base.hits, hybrid: c.hits } }));
  for (const d of [...base.diffs, ...c.diffs]) console.log(JSON.stringify(d));
  if (mode === 'saved' && (base.same !== base.total || c.same !== c.total)) process.exitCode = 1;
}
