import fs from 'node:fs';
for (const f of ['step7-swap', 'step7-swap-fill']) {
  let reads = 0, right = 0, switches = 0; const ms = [], err = [], bad = [], write = [], fill = [], seen = {};
  for (const l of fs.readFileSync(`results/${f}.jsonl`, 'utf8').trim().split('\n')) { const { ok, result: r, error } = JSON.parse(l); if (!ok) { bad.push(error); continue; }
    if (r.role === 'reader') { reads += r.reads; right += r.right; ms.push(...r.ms); err.push(...r.errors); switches += r.seen.length - 1; const k = r.seen.map((x) => x[0]).join('>'); seen[k] = (seen[k] ?? 0) + 1; } else if (r.role === 'writer') write.push(...r.log.map((x) => x[2])); else fill.push(r.ms); }
  ms.sort((a, b) => a - b);
  console.log(f, { reads, right, errors: err, failedRuns: bad, seen, switches, switchMs: write, fillMs: fill, p50: ms[ms.length >> 1], p95: ms[Math.ceil(ms.length * 0.95) - 1], max: ms.at(-1) });
}
