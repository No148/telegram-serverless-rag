// Шаг 2. Предел памяти. kind: 'buffer' — вне кучи V8 (так лежат векторы), 'heap' — обычные объекты.
export default async function ({ mb, kind = 'buffer' }) {
  const t0 = Date.now();
  const keep = [];
  for (let i = 0; i < mb; i++) {
    if (kind === 'buffer') {
      const a = new Uint8Array(1048576);
      for (let j = 0; j < a.length; j += 4096) a[j] = 1; // занять страницы по-настоящему
      keep.push(a);
    } else {
      const a = new Array(131072);                         // 8 байт на число
      for (let j = 0; j < a.length; j++) a[j] = i + j + 0.5;
      keep.push(a);
    }
  }
  let sum = 0;
  for (const a of keep) sum += a[0];
  return { mb, kind, allocated: keep.length, sum, elapsed: Date.now() - t0 };
}
