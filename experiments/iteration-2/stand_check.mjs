// Сверяет выдачу стенда с локальными списками на всех вопросах.
//   node stand_check.mjs <версия> saved|live --dev <файл разметки> [--model bge]
// Запускает tasks/r1_ask на платформе через тот же вызов, что `tgcloud run`, и дописывает results/stand-<режим>.jsonl.
import fs from 'node:fs';
import path from 'node:path';
import { HERE, args, isMain, loadQuestions } from './data.mjs';
import { evidence } from './metrics.mjs';
import { parseRun } from './report.mjs';

/** rows: ответы стенда. Порядок разделов и номера фрагментов должны совпасть, баллы до 10⁻⁹: платформа отдаёт 14 значащих цифр. */
export function compare(set, model, rows, eps = 1e-9) {
  const local = Object.fromEntries(['bm25', model].map((m) => [m, parseRun(fs.readFileSync(path.join(HERE, 'results', set.name, `${m}.jsonl`), 'utf8'), set).rows]));
  const out = { total: set.questions.length, same: 0, same5: 0, diffs: [], hits: [] };
  set.questions.forEach((q, i) => {
    const r = rows.find((x) => x.num === i + 1); const good = new Set(evidence(q)); let same = !!r; let same5 = !!r;
    for (const [name, m] of [['bm25', 'bm25'], ['dense', model]]) {
      const want = local[m][i].top; const got = r?.[name] ?? [];
      const equal = (k) => want.slice(0, k).length === got.slice(0, k).length && want.slice(0, k).every((w, j) => w[0] === got[j][0] && w[2] === got[j][2] && Math.abs(w[1] - got[j][1]) <= eps);
      const order = (k) => JSON.stringify(want.slice(0, k).map((w) => w[0])) === JSON.stringify(got.slice(0, k).map((w) => w[0]));
      if (!equal(20)) same = false;
      if (!order(5)) { same5 = false; out.diffs.push({ id: q.id, list: name, local: want.slice(0, 6), stand: got.slice(0, 6) }); }
      const hit = (l) => l.slice(0, 5).some((x) => good.has(x[0])); if (q.action === 'answer' && hit(want) !== hit(got)) out.hits.push(`${q.id}/${name}`);
    }
    out.same += same; out.same5 += same5;
  });
  return out;
}

/** Возвращает call(имя модуля, аргументы): запускает локальный код на платформе тем же вызовом, что `tgcloud run`. */
export async function connect() {
  const stand = path.join(HERE, '../iteration-0');
  const { resolveToken } = await import('../iteration-0/node_modules/@tgcloud/cli/src/core/credentials.js'); const { runFunction } = await import('../iteration-0/node_modules/@tgcloud/cli/src/api/endpoints.js');
  const sources = {}; const root = path.join(stand, 'tgcloud');
  for (const e of fs.readdirSync(root, { withFileTypes: true, recursive: true })) if (e.isFile() && e.name.endsWith('.js')) { const p = path.join(e.parentPath, e.name); sources[path.relative(root, p).replaceAll('\\', '/').replace(/\.js$/, '')] = fs.readFileSync(p, 'utf8'); }
  process.chdir(stand); const token = await resolveToken();
  return async (name, input) => (await runFunction(token, name, sources, input)).result;
}

if (isMain(import.meta.url)) {
  const a = args(); const [ver, mode] = a._; if (!(Number(ver) > 0) || !['saved', 'live'].includes(mode)) throw new Error('нужны номер версии и saved или live');
  const set = loadQuestions(a.dev); const call = await connect(); const rows = [];
  for (let num = 1; num <= set.questions.length; num++) rows.push({ num, id: set.questions[num - 1].id, ...(await call('tasks/r1_ask', { ver: Number(ver), num, saved: mode === 'saved' })) });
  const c = compare(set, a.model ?? 'bge', rows); const head = { kind: 'stand', mode, at: new Date().toISOString(), ver: Number(ver), labels: set.labelsSha, same: c.same, same5: c.same5 };
  fs.writeFileSync(path.join(HERE, 'results', `stand-${mode}.jsonl`), [head, ...rows].map((r) => JSON.stringify(r) + '\n').join(''));
  console.log(JSON.stringify({ ...head, embed: rows.map((r) => r.embed).filter((x, i, l) => l.indexOf(x) === i), wrong: rows.filter((r) => !r.right).map((r) => r.id), hits: c.hits }));
  for (const d of c.diffs) console.log(JSON.stringify(d));
}
