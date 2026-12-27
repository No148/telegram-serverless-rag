// Разбор текста модели: абзацы, списки, код, жирный и номера источников. Результат это данные, а не HTML:
// страница вставляет их через textContent, поэтому разметка и ссылки из ответа модели не выполняются.
const INLINE = /(`+)([^\n]*?[^`\n])\1|\*\*([^*\n]+)\*\*|\[(\d{1,2})\]/g;

/** [{ code } | { bold: [...] } | { cite } | { text }]. */
export function inline(text) {
  const out = []; let at = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push(m[1] ? { code: m[2].trim() } : m[3] ? { bold: inline(m[3]) } : { cite: Number(m[4]) }); at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
/** [{ pre } | { list: [строка] } | { p: [строка] }], строка это результат inline. */
export function blocks(source) {
  const out = []; let open = null; const lines = String(source).replaceAll('\r\n', '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line) && !/^\s*```.*```/.test(line)) { const body = []; while (++i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i]); out.push({ pre: body.join('\n') }); open = null; continue; }
    if (!line.trim()) { open = null; continue; }
    const item = /^\s*[*-]\s+(.*)$/.exec(line); const kind = item ? 'list' : 'p';
    if (!open || !open[kind]) { open = { [kind]: [] }; out.push(open); }
    open[kind].push(inline(item ? item[1] : line.trim()));
  }
  return out;
}
/** Простая подсветка: [{ kind: 'key' | 'string' | null, text }]. */
export function highlight(code) {
  const out = []; let at = 0;
  for (const m of code.matchAll(/("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')(\s*:)?/g)) { if (m.index > at) out.push({ kind: null, text: code.slice(at, m.index) }); out.push({ kind: m[2] ? 'key' : 'string', text: m[1] }); at = m.index + m[1].length; }
  if (at < code.length) out.push({ kind: null, text: code.slice(at) });
  return out;
}
/** Начало ответа одной строкой для списка истории. */
export const preview = (text) => String(text ?? '').replace(/```\w*|[`*]/g, '').replace(/\s*\[\d{1,2}\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 160);
