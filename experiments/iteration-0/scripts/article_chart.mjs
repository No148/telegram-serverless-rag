// Prints the stage times quoted in the article and redraws its chart:
//   node scripts/article_chart.mjs
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const input = new URL('../results/step7-page-raw.jsonl', import.meta.url);
const output = new URL('../../../articles/hybrid-search-on-telegram-serverless/images/timing-breakdown.svg', import.meta.url);

// Same order as `parts` in tgcloud/endpoints/search.js
const STAGES = ['Setup', 'BM25', 'Read vectors', 'Score vectors', 'Merge (RRF)', 'Fetch texts'];
const quantile = (a, p) => [...a].sort((x, y) => x - y)[Math.max(0, Math.ceil(a.length * p) - 1)]; // as in step7_report.mjs
const mean = (a) => a.reduce((sum, x) => sum + x, 0) / a.length;

// The log repeats earlier series, so a Map keeps one copy of each
const series = new Map();
for (const line of readFileSync(input, 'utf8').trim().split('\n')) {
  for (const [key, value] of JSON.parse(line).result.entries) series.set(key, value);
}

/** Times of every stage, then of all six together, for the 2,000-chunk searches. */
function times(parallel) {
  const rows = [...series.values()]
    .filter(({ info }) => info.name === 'search' && info.platform !== 'preview' && info.parallel === parallel && !info.input.ver)
    .flatMap((s) => s.rows);
  assert.equal(rows.length, 300);
  assert.ok(rows.every((r) => !r[5] && r[6]), 'a request failed or did not pass the check');
  return [...STAGES, 'All stages'].map((_, i) => rows.map((r) => r[7][i]));
}
const one = times(1);
const five = times(5);

const summary = (a) => [quantile(a, 0.5), quantile(a, 0.95), Math.round(mean(a) * 10) / 10];
console.log('2,000 chunks, 300 searches per workload, ms');
console.table(Object.fromEntries([...STAGES, 'All stages'].map((name, i) => {
  const [a, b] = [summary(one[i]), summary(five[i])];
  return [name, { '1x p50': a[0], '1x p95': a[1], '1x mean': a[2], '5x p50': b[0], '5x p95': b[1], '5x mean': b[2] }];
})));

// Chart. The card has its own background, so it reads the same on light and dark pages.
const p95 = STAGES.map((name, i) => ({ name, values: [quantile(one[i], 0.95), quantile(five[i], 0.95)] }));
const SERIES = [{ name: 'One search at a time', fill: '#6aabf1' }, { name: 'Five at once', fill: '#0f4a96' }];
const W = 560; const LEFT = 24; const X0 = 164; const TOP = 124; const BAR = 17; const GAP = 2; const PITCH = 52;
const H = TOP + PITCH * STAGES.length + 40;
const scale = (W - LEFT - 34 - X0) / Math.max(...p95.flatMap((s) => s.values));

/** Square at the baseline, rounded at the end that carries the value. */
const bar = (y, width, fill) => `<path fill="${fill}" d="M${X0} ${y}h${(width - 4).toFixed(1)}a4 4 0 0 1 4 4v${BAR - 8}a4 4 0 0 1-4 4H${X0}z"/>`;

const svg = [
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="title desc" font-family="system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif" font-size="17" fill="#191919">`,
  '<title id="title">p95 time of each search stage, in milliseconds</title>',
  `<desc id="desc">${p95.map((s) => `${s.name}: ${s.values[0]} with one search at a time, ${s.values[1]} with five at once.`).join(' ')}</desc>`,
  `<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="10" fill="#fff" stroke="#dcdcdc"/>`,
  `<text x="${LEFT}" y="40" font-size="20" font-weight="600">p95 time of each search stage, ms</text>`,
  `<text x="${LEFT}" y="65" font-size="16" fill="#595959">2,000 chunks, 300 searches per workload</text>`,
  ...SERIES.map(({ name, fill }, i) => `<rect x="${LEFT + i * 200}" y="84" width="14" height="14" rx="3" fill="${fill}"/><text x="${LEFT + 22 + i * 200}" y="97" font-size="16">${name}</text>`),
  `<path stroke="#c8c8c8" d="M${X0 - 0.5} ${TOP - 6}v${PITCH * STAGES.length - 4}"/>`,
  ...p95.flatMap(({ name, values }, i) => {
    const y = TOP + i * PITCH;
    return [
      `<text x="${LEFT}" y="${y + BAR + GAP / 2 + 6}">${name}</text>`,
      ...values.map((v, k) => {
        const at = y + k * (BAR + GAP);
        return `${bar(at, v * scale, SERIES[k].fill)}<text x="${(X0 + v * scale + 7).toFixed(1)}" y="${at + 14}" font-size="16">${v}</text>`;
      }),
    ];
  }),
  `<text x="${LEFT}" y="${H - 20}" font-size="15" fill="#595959">Stage percentiles don’t add up to the p95 of a whole search.</text>`,
  '</svg>',
].join('\n');

mkdirSync(new URL('.', output), { recursive: true });
writeFileSync(output, `${svg}\n`);
console.log('Chart saved to articles/hybrid-search-on-telegram-serverless/images/timing-breakdown.svg');
