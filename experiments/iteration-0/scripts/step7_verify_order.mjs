// Replay the deployed search code locally, replacing only SDK I/O and the clock.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const jsonl = name => readFileSync(`results/step7-${name}.jsonl`, 'utf8').trim().split('\n').map(JSON.parse);
const entries = new Map(jsonl('sel').flatMap(x => x.result?.entries ?? []));
const scale = jsonl('scale').filter(x => x.ok && x.args.ver === 5 && x.result.cfg === 'f32-1024-blk');
const sqlite = new DatabaseSync(':memory:');
const db = {
  run(sql, params = {}) { sqlite.prepare(sql).run(params); },
  // A numeric column name would move ahead of id in Object.values().
  values(sql, params = {}) {
    return sqlite.prepare(sql.replace('id, 0, v', 'id, 0 AS norm, v')).all(params).map(Object.values);
  },
};
const lib = new URL('../tgcloud/lib/', import.meta.url);
const source = readFileSync(new URL('hybrid.js', lib), 'utf8')
  .replace("import { db } from 'sdk';", 'let db; export function connect(adapter) { db = adapter; }')
  .replace("import { now } from './clock.js';", 'const now = Date.now;')
  .replaceAll("from './", "from '" + lib.href);
const { connect, setup, buildText, buildVectors, search } =
  await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
connect(db);

const cfg = ['f32', 1024, 'blk'];
await setup(cfg);
for (const [ver, size] of [[10, 1000], [1, 2000], [5, 5000]]) {
  await buildVectors(ver, size, cfg, 1, size);
  for (let start = 1; start <= size; start += 2000) {
    await buildText(ver, (start - 1) / 2000, start, Math.min(start + 1999, size));
  }
  for (let part = 0; part < 10; part++) {
    const saved = ver === 5 ? scale.find(x => x.i === part)?.result
      : entries.get(`s7:a:${ver}-f32-1024-blk:${part}`);
    assert.equal(saved?.rows?.length, 10, `Missing batch: ${size}/${part}`);
    let hash = 0;
    for (let i = part * 10; i < part * 10 + 10; i++) {
      const result = await search({ ver, cfg, i });
      assert.ok(result.right, `Vector or text check failed: ${size}/${i}`);
      for (const c of result.order) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) | 0;
    }
    assert.equal(hash, saved.hash, `Ranking mismatch: ${size}/${part}`);
  }
  console.log(`${size} chunks: 10/10 batch hashes matched (100 queries, vector + BM25 top 10)`);
}
sqlite.close();
