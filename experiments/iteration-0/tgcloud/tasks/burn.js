// Шаг 2. Предел времени: считает заданное число итераций, раз в 100 млн пишет отметку в лог.
export default async function ({ iterations }) {
  const t0 = Date.now();
  let x = 1;
  const chunk = 1e8;
  for (let done = 0; done < iterations; done += chunk) {
    const n = Math.min(chunk, iterations - done);
    for (let i = 0; i < n; i++) x = (Math.imul(x, 1664525) + 1013904223) | 0;
  }
  return { iterations, elapsed: Date.now() - t0, x };
}
