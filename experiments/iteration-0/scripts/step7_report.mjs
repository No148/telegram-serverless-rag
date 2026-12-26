// Сводка шага 7 по сырым данным: node scripts/step7_report.mjs sel results/<файл>.jsonl | page results/<файл>.jsonl
import fs from 'node:fs';
const [mode, file] = process.argv.slice(2);
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.max(0, Math.ceil(s.length * p) - 1)]; };
const PARTS = ['подготовка', 'bm25', 'чтение', 'близость', 'rrf', 'тексты', 'всего'];
const entries = new Map();
for (const l of fs.readFileSync(file, 'utf8').trim().split('\n')) for (const [k, v] of JSON.parse(l).result?.entries ?? []) entries.set(k, v);

if (mode === 'runs') { // ответы tasks/x7_query, запущенной через run
  const by = new Map();
  for (const l of fs.readFileSync(file, 'utf8').trim().split('\n')) { const r = JSON.parse(l); const k = `${r.args.ver}-${r.args.cfg.join('-')}`; let g = by.get(k); if (!g) by.set(k, (g = { rows: [], right: 0, bad: [] })); if (r.ok) { g.rows.push(...r.result.rows); g.right += r.result.right; } else g.bad.push(String(r.error).slice(0, 110)); }
  for (const [k, g] of by) { const p = (i, x) => (g.rows.length ? q(g.rows.map((r) => r[i]), x) : '-'); console.log(k.padEnd(18), 'запросов', g.rows.length, 'верных', g.right, '| p50/p95/max', p(6, .5), p(6, .95), p(6, 1), '| p95:', PARTS.slice(0, 6).map((n, i) => `${n} ${p(i, .95)}`).join(', '), g.bad.length ? `| упавших запусков ${g.bad.length}: ${[...new Set(g.bad)].join('; ')}` : ''); }
  process.exit();
}
if (mode === 'sel') {
  // Optional CLI reruns replace failed or absent task parts, never successful parts.
  if (process.argv[4]) {
    for (const line of fs.readFileSync(process.argv[4], 'utf8').trim().split('\n')) {
      const { ok, args, result } = JSON.parse(line);
      if (!ok) continue;
      const key = `s7:a:${args.ver}-${args.cfg.join('-')}:${args.part}`;
      if (entries.get(key)?.rows) throw new Error(`Duplicate part: ${key}`);
      entries.set(key, result);
    }
  }
  const by = new Map();
  for (const [k, v] of entries) { const m = k.match(/^s7:\w+:(.+):(\d+)$/); if (!m || k.startsWith('s7:handler')) continue; let g = by.get(m[1]); if (!g) by.set(m[1], (g = { rows: [], cold: [], right: 0, hash: [], errors: 0 })); if (v.error) { g.errors++; console.log(k, v.error); continue; } g.rows.push(...v.rows); g.cold.push(v.rows[0]); g.right += v.right; g.hash[m[2]] = v.hash; }
  const same = new Map();
  for (const [k, g] of by) { const p = (i, x) => q(g.rows.map((r) => r[i]), x); const base = k.replace(/-(row|blk)$/, ''); const h = g.hash; const eq = same.has(base) ? h.every((x, i) => same.get(base)[i] === undefined || x === same.get(base)[i]) : null; same.set(base, h);
    console.log(k.padEnd(18), 'запросов', g.rows.length, 'верных', g.right, 'ошибок', g.errors, '| p50/p95/max', p(6, .5), p(6, .95), p(6, 1), '| p95:', PARTS.slice(0, 6).map((n, i) => `${n} ${p(i, .95)}`).join(', '), '| первый в запуске, макс', Math.max(...g.cold.map((r) => r[6])), eq === null ? '' : eq ? '| способы совпали' : '| СПОСОБЫ РАЗОШЛИСЬ'); }
} else {
  // Методика: к времени прибавляем max(0, ожидание − медиана ожидания последовательной серии)
  const all = [...entries].filter(([k]) => k.startsWith('series:')).map(([k, v]) => ({ k, ...v })).filter((s) => s.info.title && s.info.platform !== 'preview'); // без репетиций
  const wait = (r) => r[2] - r[1] - (r[4] - r[3]);
  const med = {}; for (const s of all) if (s.info.parallel === 1) (med[s.info.name + (s.info.input.ver ?? '')] ??= []).push(...s.rows.filter((r) => !r[5]).map(wait));
  // Поиск по реальному корпусу идёт по активной версии, поэтому в серии она должна быть одна и записана в каждой строке
  for (const s of all) if (s.info.name === 'realSearch') {
    const seen = [...new Set(s.rows.filter((r) => !r[5]).map((r) => r[9] || null))];
    if (seen.length > 1) throw new Error(`${s.k}: в серии разные версии корпуса: ${seen.map((v) => v ?? 'не записана').join(', ')}`);
    s.ver = seen[0] ?? null;
  }
  const groups = new Map(); for (const s of all) { const key = s.info.name === 'realSearch' ? `${s.info.title}, версия ${s.ver ?? 'не записана'}` : `${s.info.title}`; groups.set(key, [...(groups.get(key) ?? []), s]); }
  const line = (name, list) => {
    const rows = list.flatMap((s) => s.rows); const ok = rows.filter((r) => !r[5]); const s0 = list[0].info; const m = q(med[s0.name + (s0.input.ver ?? '')] ?? [0], .5);
    const exec = ok.map((r) => r[4] - r[3]); const adj = ok.map((r) => r[4] - r[3] + Math.max(0, wait(r) - m)); const wall = ok.map((r) => r[2] - r[1]);
    // Группа пересекалась, если на платформе хотя бы два запуска шли одновременно; полная, если все сразу
    let some = 0, full = 0, n = 0; const P = s0.parallel;
    if (P > 1) for (const s of list) for (let i = 0; i < s.rows.length; i += P) { const g = s.rows.slice(i, i + P).filter((r) => !r[5]).sort((a, b) => a[3] - b[3]); n++; if (g.some((r, j) => j && r[3] < g[j - 1][4])) some++; if (Math.max(...g.map((r) => r[3])) < Math.min(...g.map((r) => r[4]))) full++; }
    console.log(`${name}: ${rows.length}, ошибок ${rows.length - ok.length}, неверных ${ok.filter((r) => !r[6]).length} | с ожиданием p50/p95/max ${[.5, .95, 1].map((p) => Math.round(q(adj, p))).join('/')} | на платформе ${[.5, .95, 1].map((p) => q(exec, p)).join('/')} | на странице ${[.5, .95, 1].map((p) => Math.round(q(wall, p))).join('/')}` + (ok[0]?.[7] ? ` | чтение p50 ${q(ok.map((r) => r[7][2]), .5)} | части p95 ${PARTS.map((t, i) => `${t} ${q(ok.map((r) => r[7][i]), .95)}`).join(', ')}` : '') + (n ? ` | групп с пересечением ${some} из ${n}, все сразу ${full}` : ''));
    for (const r of rows.filter((x) => x[5]).slice(0, 5)) console.log('   ошибка', r[0], r[5]);
  };
  for (const [name, list] of groups) { line(name, list); if (list.length > 1) for (const s of list) line(`   ${s.info.at} с ${s.info.from}`, [s]); }
}
