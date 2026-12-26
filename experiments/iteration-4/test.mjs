// Проверки на вымышленных данных: node test.mjs. Без сети, ключей, корпуса и настоящих вопросов.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WHOLE_LIMIT, buildContext, sectionUrl, size } from '../../bot/tgcloud/lib/context.js';
import { LLMS, MAX_TOKENS, languageOf, llmRequest, messagesFor, parseCompletion } from '../../bot/tgcloud/lib/llm_request.js';
import { parseReply } from '../../bot/tgcloud/lib/reply.js';
import { guard } from '../iteration-2/data.mjs';
import { blindRows } from './blind.mjs';
import { bySection, prepare } from './context.mjs';
import { choose, judge, quantile, summarize } from './metrics.mjs';
import { report } from './report.mjs';
import { attempt, keyOf, planOf, runAll } from './run.mjs';

globalThis.fetch = () => { throw new Error('тест не должен выходить в сеть'); };

// Контекст: раздел до предела целиком, длиннее только лучший фрагмент, порядок и номера сохраняются
{
  const body = (section, n) => `Types > ${section}\n${'x'.repeat(n - size(`Types > ${section}\n`))}`;
  const data = { 'api:a': [[1, body('A', 1200)], [2, body('A', 1200)], [3, body('A', 1200)]], 'api:b': [[4, body('B', 1200)], [5, body('B', 1200)], [6, body('B', 1201)]], 'faq:intro': [[7, '😀'.repeat(WHOLE_LIMIT)]] };
  const c = buildContext([['api:b', 0.9, 5], ['api:a', 0.8, 2], ['faq:intro', 0.7, 7]], (s) => data[s]);
  assert.deepEqual(c.map((s) => [s.n, s.whole, s.chunks]), [[1, false, [5]], [2, true, [1, 2, 3]], [3, true, [7]]]);
  assert.deepEqual([c[0].title, c[0].path, c[0].text], ['B', 'Types > B', data['api:b'][1][1]]);
  assert.equal(c[1].text, data['api:a'].map((x) => x[1]).join('\n')); assert.equal(c[2].url, 'https://core.telegram.org/bots/faq');
  assert.equal(buildContext(Array.from({ length: 9 }, () => ['api:a', 1, 1]), (s) => data[s]).length, 5); assert.deepEqual(buildContext([], () => []), []);
  assert.throws(() => buildContext([['api:a', 1, 9]], (s) => data[s]), /нет фрагмента 9/);
  assert.equal(sectionUrl('api:sendmessage'), 'https://core.telegram.org/bots/api#sendmessage');
  for (const bad of ['evil:x', 'api:', 'api:a"b', 'sendmessage']) assert.throws(() => sectionUrl(bad), /неизвестный раздел/);
}
// Факт считается переданным, только если в источнике есть все его места
const q = (id, facts, lang = 'en') => ({ id, lang, action: facts ? 'answer' : 'refuse', question: lang === 'ru' ? 'Вопрос?' : 'Question?', facts: facts ?? [], reason: 'r', boundary: 'b' });
const fact = (section, ...rows) => ({ fact: `о ${section}`, evidence: [{ section_id: section, places: rows.map((row) => ({ block: 1, row })) }] });
{
  const chunk = (section, row, n = 1900) => ({ section_id: section, text: `T > ${section}\n${'y'.repeat(n)}`, spans: [{ block: 1, row }] });
  const of = bySection([chunk('api:a', 0), chunk('api:a', 1), chunk('api:b', 0, 10), chunk('api:b', 1, 10)]);
  const top = [['api:a', 1, 1], ['api:b', 0.9, 4]]; const p = (...facts) => prepare(q('t', facts), top, of);
  assert.deepEqual(p(fact('api:a', 0), fact('api:b', 0, 1)).sources.map((s) => s.covers), [[0], [1]]);
  assert.equal(p(fact('api:a', 0)).full, true); assert.equal(p(fact('api:a', 1)).full, false); assert.equal(p(fact('api:a', 0, 1)).full, false);
  assert.equal(prepare(q('t'), top, of).full, false); assert.throws(() => of('api:z'), /нет раздела/);
}
console.log('Контекст: проверено');

// Разбор ответа
{
  const r = parseReply('STATUS: answer\nUse `x` [1]. Then y [2, 3][1].');
  assert.deepEqual([r.status, r.text, r.cited, r.dropped, r.urls], ['answer', 'Use `x` [1]. Then y [2][3][1].', [1, 2, 3], [], false]);
  assert.equal(parseReply('**STATUS: none**\r\n\r\nНет.').status, 'none'); assert.equal(parseReply('**STATUS: none**\r\nНет.').text, 'Нет.');
  assert.deepEqual(parseReply('Без статуса [1]').status, null); assert.equal(parseReply('STATUS: maybe\nx').status, null);
  const alien = parseReply('STATUS: answer\nA [7]. B [2,9].'); assert.deepEqual([alien.text, alien.cited, alien.dropped], ['A. B [2].', [2], [7, 9]]);
  assert.deepEqual(parseReply('A [3].', 2).dropped, [3]);
  const wide = parseReply('Поле【2†source】 и【4】.'); assert.deepEqual([wide.text, wide.cited], ['Поле[2] и[4].', [2, 4]]);
  // Код не меняется: индексы, знаки MarkdownV2 и сама обратная кавычка
  const code = 'Escape `_ * [ ] ( ) ~ > # + - = | { } . !` and `` ` `` [1], see `photo[2]` and photo[0]';
  const kept = parseReply(code); assert.deepEqual([kept.text, kept.cited], [code, [1]]);
  assert.equal(parseReply('см. https://example.com [1]').urls, true); assert.equal(parseReply(null).text, ''); assert.equal(parseReply('STATUS: answer').text, '');
}
// Запрос и ответ сервиса
{
  const m = messagesFor('Как?', [{ n: 1, text: 'первый' }, { n: 2, text: 'второй' }]);
  assert.match(m[1].content, /\[1\]\nпервый\n\n\[2\]\nвторой\n\nQUESTION\n\nКак\?\n\nReply in Russian\.$/); assert.match(messagesFor('How?', [{ n: 1, text: 'x' }])[1].content, /English\.$/);
  assert.throws(() => messagesFor('Как?', []), /источника/); assert.throws(() => messagesFor(' ', [{ n: 1, text: 'x' }]), /текст вопроса/); assert.equal(languageOf('sendMessage?'), 'en');
  const r = llmRequest('gptoss', m, { account: 'A', token: 'T' }); const body = JSON.parse(r.options.body);
  assert.deepEqual([body.model, body.max_completion_tokens, body.reasoning_effort, r.url.includes('/accounts/A/')], [LLMS.gptoss.id, MAX_TOKENS, 'low', true]);
  assert.equal(JSON.parse(llmRequest('gemma', m, {}).options.body).chat_template_kwargs.enable_thinking, false); assert.throws(() => llmRequest('constructor', m, {}), /неизвестная модель/);
  const ok = JSON.stringify({ choices: [{ message: { content: 'x' }, finish_reason: 'stop' }], usage: { prompt_tokens: 2200, completion_tokens: 500 } });
  assert.deepEqual(parseCompletion('gptoss', 200, ok), { text: 'x', finish: 'stop', input: 2200, output: 500, neurons: 53.64 });
  assert.throws(() => parseCompletion('gptoss', 500, '{}'), (e) => e.status === 500); assert.throws(() => parseCompletion('gptoss', 200, 'x'), /не JSON/); assert.throws(() => parseCompletion('gptoss', 200, '{"choices":[{}]}'), /расхода/);
}
console.log('Запрос и разбор ответа: проверено');

// Исход попытки
const src = [{ n: 1, section: 'api:a', covers: [0] }, { n: 2, section: 'api:b', covers: [1] }, { n: 3, section: 'api:c', covers: [] }];
const row = (text, more = {}) => ({ text, finish: 'stop', ms: 1000, totalMs: 1000, tries: 1, neurons: 30, sources: src, ...more });
const grade = (facts, more = {}) => ({ facts, unsupported: false, refused: false, ...more });
{
  const two = q('t', [fact('api:a', 0), fact('api:b', 0)]); const good = 'STATUS: answer\nA [1]. B [2].'; const is = (r, g, question = two) => judge(question, r, g).outcome;
  assert.equal(is(row(good), grade([true, true])), 'solved');
  assert.equal(is(row(good), grade([true, false])), 'incomplete');
  assert.equal(is(row('STATUS: answer\nA [1]. B [3].'), grade([true, true])), 'incomplete'); // источник не подтверждает факт
  assert.equal(is(row('STATUS: answer\nA. B.'), grade([true, true])), 'incomplete');
  assert.equal(is(row(good), grade([true, true], { unsupported: true })), 'unsupported');
  assert.equal(is(row(good, { finish: 'length' }), grade([true, true])), 'failed');
  assert.equal(is(row(good, { finish: 'length' }), grade([true, true], { unsupported: true })), 'unsupported');
  assert.equal(is({ error: 'x', ms: 1, sources: src }), 'failed'); assert.equal(is(row('')), 'failed');
  assert.equal(is(row('STATUS: none\nA [1]. B [2].'), grade([true, true])), 'incomplete');
  assert.equal(is(row(good), grade([true, true]), q('t', two.facts, 'ru')), 'incomplete'); // ответ не на языке вопроса
  assert.deepEqual(judge(two, row('A [1]. B [2]. [8] https://x.y'), grade([true, true])).format, ['нет статуса', 'чужой номер источника', 'ссылка в тексте']);
  const no = q('n'); assert.equal(is(row('STATUS: none\nNot found.'), grade([], { refused: true }), no), 'solved');
  assert.equal(is(row('STATUS: answer\nUse x [1].'), grade([]), no), 'incomplete'); assert.equal(is(row('STATUS: none\nUse x.'), grade([], { refused: true, unsupported: true }), no), 'unsupported');
  assert.deepEqual(judge(no, row('STATUS: answer\nNot found.'), grade([], { refused: true })).format, ['отказ со статусом answer']);
  assert.throws(() => is(row(good)), /нет оценки/); assert.throws(() => is(row(good), grade([true])), /нужно фактов: 2/); assert.throws(() => is(row(good), { facts: [true, true], refused: false }), /unsupported/);
}
// Вопрос решён, только если решены обе попытки
{
  const one = q('t', [fact('api:a', 0)]); const a = (g, more) => ({ question: one, full: true, row: row('STATUS: answer\nA [1].', more), grade: g });
  assert.deepEqual(summarize([a(grade([true])), a(grade([true]))]).solved, ['t']);
  const s = summarize([a(grade([true]), { ms: 10 }), a(grade([false], { refused: true }), { ms: 20, totalMs: 5000, tries: 2 })]); assert.deepEqual([s.total, s.repeated], [{ p50: 1000, p95: 5000, max: 5000 }, 1]); assert.deepEqual([s.solved, s.falseRefusals, s.p95, s.outcomes.incomplete], [[], 1, 20, 1]);
  assert.throws(() => summarize([a(grade([true]))]), /попыток 1/);
  assert.deepEqual([quantile([3, 1, 2], 0.5), quantile(Array.from({ length: 52 }, (_, i) => i + 1), 0.95), quantile([5], 0.95)], [2, 50, 5]);
}
// Правило выбора: границы каждого условия
{
  const s = (solved, refusals, unsupported, p95) => ({ solved: Array(solved).fill('q'), refusals: Array(refusals).fill('r'), outcomes: { unsupported }, p95 }); const base = s(10, 7, 3, 3000);
  const pick = (g, o = base) => choose({ gptoss: o, gemma: g });
  assert.equal(pick(s(12, 7, 3, 6000)).model, 'gemma'); assert.equal(pick(s(11, 8, 0, 1000)).model, 'gptoss');
  for (const g of [s(14, 6, 3, 3000), s(14, 7, 4, 3000), s(14, 7, 3, 6001)]) assert.equal(pick(g).model, 'gptoss');
  assert.deepEqual(pick(s(0, 0, 9, 9999)).stop, []); assert.equal(pick(s(0, 0, 0, 1), s(10, 7, 5, 6000)).stop.length, 0); assert.equal(pick(s(0, 0, 0, 1), s(10, 7, 6, 6001)).stop.length, 2);
}
console.log('Оценка и выбор: проверено');

// Прогон с поддельной моделью: полный проход, продолжение, повторы, лимит, слепой список, отчёт
{
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'it4-')), 'answers.jsonl'); const inputs = { corpus: 'c', sets: {} };
  const items = [q('q-1', [fact('api:a', 0)]), q('q-2', null)].map((question) => ({ question, sources: src.map((s) => ({ ...s, text: `текст ${s.n}` })) })); let calls = 0;
  const reply = (text) => ({ status: 200, text: JSON.stringify({ choices: [{ message: { content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 10 } }) });
  const send = async () => { if (++calls === 5) throw new Error('HTTP 429: used up your daily free allocation of 10,000 neurons'); return reply('STATUS: answer\nA [1].'); };
  await assert.rejects(runAll({ items, inputs, send, file }), /дневной лимит/); assert.equal(await runAll({ items, inputs, send, file }), 8); assert.equal(calls, 9);
  await runAll({ items, inputs, send, file }); assert.equal(calls, 9); await assert.rejects(runAll({ items, inputs: { ...inputs, corpus: 'd' }, send, file }), /другим кодом/);
  const answers = fs.readFileSync(file, 'utf8').trim().split('\n').slice(1).map((l) => JSON.parse(l));
  assert.deepEqual(answers.map((a) => a.key), planOf(items).map((p) => p.key)); assert.equal(new Set(answers.map((a) => a.key)).size, 8); assert.equal(answers[0].key, keyOf(answers[0].id, answers[0].model, answers[0].run));
  const blind = blindRows(items, answers); assert.equal(blind.length, 8); assert.doesNotMatch(JSON.stringify(blind), /gptoss|gemma|"run"|"ms"|"model"/);
  const grades = answers.map((a) => ({ key: a.key, ...grade(a.id === 'q-1' ? [true] : [], { refused: a.id === 'q-2' }) })); const questions = items.map((x) => x.question);
  const text = report(questions, answers, grades); assert.match(text, /Решено в обоих прогонах, из 1, возможно 1 \| 1 \| 1/); assert.match(text, /Модель по правилу: \*\*gpt-oss-20b\*\*/);
  assert.throws(() => report(questions, answers, grades.slice(1)), /нет оценок: 1/); assert.throws(() => report(questions, answers, [...grades, { ...grades[0], key: 'x' }]), /лишние оценки/);
  assert.throws(() => report(questions, answers, [...grades, grades[0]]), /повторяется/); assert.throws(() => report(questions, answers.slice(1), grades.filter((g) => g.key !== answers[0].key)), /попыток 3/);
  const p = { item: items[0], model: 'gptoss' }; const seq = (...list) => async () => { const x = list.shift(); if (x instanceof Error) throw x; return x; };
  assert.equal((await attempt(seq({ status: 500, text: '{}' }, new Error('сеть'), reply('x')), p, 0)).tries, 3); assert.equal((await attempt(seq({ status: 500, text: '{}' }, { status: 500, text: '{}' }, { status: 500, text: '{}' }), p, 0)).error.slice(0, 8), 'HTTP 500');
  { const slow = await attempt(seq({ status: 500, text: '{}' }, reply('x')), p, 60); assert.ok(slow.totalMs >= 55 && slow.ms < 50, JSON.stringify(slow)); const one = await attempt(seq(reply('x')), p, 60); assert.ok(one.totalMs === one.ms || one.totalMs - one.ms === 1); }
  // Дневной предел: вчерашний расход не считается, сегодняшний останавливает до вызова
  for (const [at, stops] of [[new Date().toISOString(), true], ['2020-01-01T00:00:00.000Z', false]]) {
    const f = `${file}.${stops}`; const [head, first] = fs.readFileSync(file, 'utf8').split('\n'); fs.writeFileSync(f, `${head}\n${JSON.stringify({ ...JSON.parse(first), at, neurons: 9000 })}\n`); let n = 0;
    const go = runAll({ items, inputs, send: async () => { n++; return reply('x'); }, file: f }); if (stops) { await assert.rejects(go, /за сутки израсходовано 9000/); assert.equal(n, 0); } else { await go; assert.equal(n, 7); }
  }
  assert.equal((await attempt(seq({ status: 400, text: '{}' }), p, 0)).tries, 1); assert.equal((await attempt(seq(Object.assign(new Error('нет ответа 30 с'), { timeout: true })), p, 0)).tries, 1);
}
assert.throws(() => guard('../iteration-1/local/holdout/holdout.jsonl'), /закрыта до итерации 6/);
console.log('Прогон, слепой список и отчёт: проверено');
