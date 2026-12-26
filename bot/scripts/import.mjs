// Загружает корпус и векторы bge-m3 в базу бота и включает версию. Моделей не вызывает.
//   node scripts/import.mjs <версия>
// Нужны локальная сборка корпуса (experiments/iteration-1) и векторы (experiments/iteration-2/local).
// Повторный запуск продолжает с того же места. В консоль попадают только шаги и размеры, без текстов.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { split, vectorSet } from '../../experiments/iteration-0/scripts/real_import.mjs';
import { BUILD, CORPUS } from '../../experiments/iteration-2/data.mjs';
import { LOCAL, loadCorpus } from '../../experiments/iteration-2/embed.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const STAND = 'app9155181806:'; // бот стенда с экспериментами

/** Всё, что нужно загрузить, с хешами. */
export function prepare() {
  const build = split(BUILD, 60000); const { info, data } = loadCorpus(LOCAL, 'bge', build.n);
  return { corpus: CORPUS, build, vectors: vectorSet({ n: build.n, sha: info.sha256 }, data, []) };
}
/** call(args) выполняет tasks/corpus. */
export async function load({ ver, corpus, build, vectors, call, log = () => {} }) {
  const step = async (action, args = {}, name = action) => { const r = await call({ action, ver, ...args }); log(name); return r; };
  const known = await step('begin', { corpus, sha: build.chunksSha, n: build.n, parts: build.parts.length, vectors: vectors.info.sha });
  if (known.status === 'loading') {
    for (const p of build.parts) if (!known.parts.includes(p.part)) await step('part', { part: p.part, sha: p.sha, docs: p.docs }, `текст ${p.part} из ${build.parts.length}`);
    for (const p of vectors.parts) if (!known.vparts.includes(p.part)) await step('vpart', p, `векторы ${p.part} из ${vectors.parts.length}`);
    await step('index'); for (let i = 0; i < vectors.blocks; i++) await step('vblock', { step: i }, `блок ${i + 1} из ${vectors.blocks}`);
    await step('ready', { hashes: build.parts.map((p) => p.sha) });
  }
  return step('activate');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.chdir(ROOT); const ver = Number(process.argv[2]);
  if (!(Number.isSafeInteger(ver) && ver > 0)) throw new Error('нужен номер версии, например 1');
  const { resolveToken } = await import('../node_modules/@tgcloud/cli/src/core/credentials.js');
  const { runFunction } = await import('../node_modules/@tgcloud/cli/src/api/endpoints.js');
  const token = await resolveToken(); if (token.startsWith(STAND)) throw new Error('это бот стенда. Привяжите папку bot к новому боту: npx tgcloud login');
  const sources = {};
  for (const e of fs.readdirSync('tgcloud', { withFileTypes: true, recursive: true })) if (e.isFile() && e.name.endsWith('.js')) {
    const p = path.join(e.parentPath, e.name).replaceAll('\\', '/'); sources[p.replace(/^tgcloud\//, '').replace(/\.js$/, '')] = fs.readFileSync(p, 'utf8');
  }
  const call = async (args) => {
    for (let attempt = 1; ; attempt++) try { return (await runFunction(token, 'tasks/corpus', sources, args)).result; } catch (e) {
      const why = String(e.description || e.message).slice(0, 160); console.log(`${args.action}: ошибка ${e.status ?? ''} ${why}`);
      // Повторяем только обрыв связи и ограничение частоты: все шаги можно выполнить ещё раз
      if ((e.status && ![429, 504].includes(e.status)) || attempt === 5) throw new Error(`остановлено на ${args.action}, повторный запуск продолжит`);
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  };
  console.log(JSON.stringify(await load({ ver, ...prepare(), call, log: (name) => console.log(name) })));
}
