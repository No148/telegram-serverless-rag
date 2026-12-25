// Шаг 5. Ставит развёрнутые проверки в очередь.
import { tasks } from 'sdk';

export default async function ({ runId, plan }) {
  const list = plan === 'long'
    ? [16, 28].map((n) => ['slow', { name: `delay${n}`, url: `https://httpbin.dev/delay/${n}` }])
    : plan === 'slow'
    ? [['slow', { name: 'delay5', url: 'https://httpbin.org/delay/5' }], ['slow', { name: 'delay10', url: 'https://httpbin.org/delay/10' }],
       ['slow', { name: 'drip15', url: 'https://httpbin.org/drip?duration=1&delay=15&numbytes=2' }], ['slow', { name: 'sleep15', url: 'https://httpstat.us/200?sleep=15000' }], ['slow', { name: 'sleep40', url: 'https://httpstat.us/200?sleep=40000' }]]
    : ['gemma', 'qwen', 'bge'].map((model) => ['embed_series', { model }]);
  for (const [n, i] of list) await tasks.enqueue(n, { ...i, runId });
  return { queued: list.length };
}
