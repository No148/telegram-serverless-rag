import fs from 'node:fs';
import assert from 'node:assert/strict';

const inputs = {
  swap: ['step7-swap-limited', 'step7-swap-b', 'step7-swap'],
  fill: ['step7-swap-fill-limited', 'step7-swap-fill-b', 'step7-swap-fill'],
};
for (const [mode, files] of Object.entries(inputs)) {
  const swap = mode === 'swap';
  // step7_swap.sh waits for each round. Build calls have no startAt.
  const width = swap ? 5 : 7;
  let reads = 0, switches = 0, errors = 0, right = 0;
  for (const file of files) {
    const rows = fs.readFileSync(`results/${file}.jsonl`, 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(rows.length % width, 0, file);
    for (let i = 0; i < rows.length; i += width) {
      const group = rows.slice(i, i + width);
      const attempts = group.filter(x => x.args.role === 'reader');
      assert.equal(attempts.length, 4);
      assert.equal(new Set(group.filter(x => x.args.role).map(x => x.args.startAt)).size, 1);
      const readers = attempts.filter(x => x.ok).map(x => x.result);
      const writes = group.filter(x => swap ? x.args.role === 'writer' : x.module === 'tasks/x7_build');
      assert.equal(writes.length, width - 4);
      const done = writes.filter(x => x.ok).map(x => x.result);
      const log = swap ? done[0]?.log ?? [] : [];
      const seen = readers.map(r => r.seen.map(([v]) => v).join('>'));
      const counted = readers.length > 0 && (swap
        ? log.map(([v]) => v).join() === '2,1' && seen.includes('1>2>1')
        : done.map(r => `${r.what}:${r.from}-${r.to}`).sort().join() === 'text:1-2000,vec:1-1024,vec:1025-2000');
      const ms = readers.flatMap(r => r.ms).sort((a, b) => a - b);
      const n = readers.reduce((s, r) => s + r.reads, 0);
      const passed = readers.reduce((s, r) => s + r.right, 0);
      const failed = readers.flatMap(r => r.errors).length;
      assert.equal(n, ms.length + failed);
      console.log(file, i / width + 1, counted ? 'included' : 'excluded',
        { readers: readers.length, reads: n, right: passed, errors: failed, seen,
          successfulWrites: done.length, failedRuns: group.length - readers.length - done.length,
          switchMs: log.map(x => x[2]), p95: ms[Math.ceil(ms.length * .95) - 1] });
      if (counted) {
        reads += n;
        switches += log.length;
        errors += failed;
        right += passed;
      }
    }
  }
  console.log(mode, { reads, right, errors, switches });
}
