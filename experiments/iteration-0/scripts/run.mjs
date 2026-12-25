// Запускает модуль на платформе через тот же вызов, что `tgcloud run`,
// и дописывает полный ответ в results/<файл>.jsonl.
//   node scripts/run.mjs <файл> <модуль> '<json>' [повторы] [одновременно]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveToken } from '../node_modules/@tgcloud/cli/src/core/credentials.js';
import { runFunction } from '../node_modules/@tgcloud/cli/src/api/endpoints.js';

process.chdir(path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const [out, module, json = '{}', repeat = '1', parallel = '1'] = process.argv.slice(2);
// '@путь' читает аргументы из файла
const args = JSON.parse(json.startsWith('@') ? fs.readFileSync(json.slice(1), 'utf8') : json);
if (Number(parallel) > 10) throw new Error('Больше 10 одновременных запусков план не разрешает');

const cli = JSON.parse(fs.readFileSync('node_modules/@tgcloud/cli/package.json', 'utf8')).version;
const sources = {};
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.posix.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.js')) sources[p.replace(/^tgcloud\//, '').replace(/\.js$/, '')] = fs.readFileSync(p, 'utf8');
  }
})('tgcloud');
const token = await resolveToken();

async function once(i) {
  const at = new Date().toISOString();
  const t0 = performance.now();
  const rec = { at, cli, via: 'run', module, args, i };
  try {
    const r = await runFunction(token, module, sources, { ...args, n: i });
    Object.assign(rec, { ok: true, platformMs: Math.round(r.time * 1e6) / 1000, result: r.result, log: r.log?.length ? r.log : undefined });
  } catch (e) {
    Object.assign(rec, { ok: false, status: e.status, type: e.type, error: e.description || e.message, parameters: e.parameters });
  }
  rec.wallMs = Math.round(performance.now() - t0);
  fs.appendFileSync(`results/${out}.jsonl`, JSON.stringify(rec) + '\n');
  return rec;
}

let stop = false;
for (let i = 0; i < Number(repeat) && !stop; i += Number(parallel)) {
  // RETRY=1 повторяет вызов при обрыве связи. Только для заполнения: в замерах обрыв считается ошибкой
  const attempt = async (k) => { let r = await once(k); for (let t = 0; process.env.RETRY && t < 3 && !r.ok && (!r.status || r.status === 504); t++) r = await once(k); return r; };
  const group = await Promise.all(Array.from({ length: Math.min(Number(parallel), Number(repeat) - i) }, (_, k) => attempt(i + k)));
  for (const r of group) {
    console.log(JSON.stringify(r.ok ? { i: r.i, platformMs: r.platformMs, wallMs: r.wallMs, ...r.result } : r));
    if (r.type === 'RATE_LIMITED' || r.status === 429) stop = true;
  }
}
if (stop) { console.error('Платформа ограничила частоту, серия остановлена'); process.exit(2); }
