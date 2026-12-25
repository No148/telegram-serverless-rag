// Шаг 2. Какие стандартные функции есть в среде и работают ли они на деле.
const attempt = async (fn) => {
  try { return { ok: true, value: await fn() }; }
  catch (e) { return { ok: false, error: `${e?.name}: ${e?.message}` }; }
};

export default async function () {
  const names = [
    'performance', 'TextEncoder', 'TextDecoder', 'atob', 'btoa', 'crypto', 'AbortController',
    'AbortSignal', 'WebAssembly', 'setTimeout', 'setInterval', 'queueMicrotask', 'structuredClone',
    'URL', 'URLSearchParams', 'Intl', 'SharedArrayBuffer', 'Atomics', 'WeakRef', 'fetch',
    'ReadableStream', 'DecompressionStream', 'Worker', 'Float16Array', 'eval', 'Function', 'process', 'Deno',
  ];
  const types = {};
  for (const n of names) types[n] = typeof globalThis[n];

  const checks = {
    performanceNow: await attempt(() => performance.now()),
    textDecoder: await attempt(() => new TextDecoder().decode(new Uint8Array([208, 191, 209, 128]))),
    atob: await attempt(() => atob('0L8=').length),
    randomUUID: await attempt(() => crypto.randomUUID().length),
    getRandomValues: await attempt(() => crypto.getRandomValues(new Uint8Array(4)).length),
    subtleSha256: await attempt(async () => (await crypto.subtle.digest('SHA-256', new Uint8Array(1))).byteLength),
    abortController: await attempt(() => { const c = new AbortController(); c.abort(); return c.signal.aborted; }),
    abortSignalTimeout: await attempt(() => typeof AbortSignal.timeout(1000)),
    // (module (func (export "f") (result i32) i32.const 42))
    wasm: await attempt(async () => {
      const b = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 127, 3, 2, 1, 0, 7, 5, 1, 1, 102, 0, 0, 10, 6, 1, 4, 0, 65, 42, 11]);
      return new WebAssembly.Instance(new WebAssembly.Module(b)).exports.f();
    }),
    dynamicCode: await attempt(() => new Function('return 1')()),
    normalizeNFKC: await attempt(() => 'ﬁ'.normalize('NFKC')),
    unicodeRegex: await attempt(() => 'Привет retry_after'.match(/[\p{L}\p{N}_]+/gu)),
    segmenter: await attempt(() => typeof Intl.Segmenter),
  };
  return { types, checks, globals: Object.getOwnPropertyNames(globalThis).filter((n) => !/^[A-Z]/.test(n)) };
}
