// Разбор ответа модели и тексты сообщений: node test/reply.mjs. Без сети и ключей.
import assert from 'node:assert/strict';
import { parseReply, unknownNames } from '../tgcloud/lib/reply.js';
import { answer, failed, found, markup } from '../tgcloud/lib/render.js';

const is = (raw, status, text, cited = [], count) => { const r = parseReply(raw, count); assert.deepEqual([r.status, r.text, r.cited], [status, text, cited], raw); return r; };
// Исправная строка статуса
is('STATUS: answer\nUse `x` [1]. Then y [2, 3][1].', 'answer', 'Use `x` [1]. Then y [2][3][1].', [1, 2, 3]);
is('**STATUS: none**\r\n\r\nНет.', 'none', 'Нет.'); is('STATUS: answer', 'answer', ''); is('Без статуса [1]', null, 'Без статуса [1]', [1]); is(null, null, '');
// Испорченная: первые три вида встретились в прогоне 26 декабря
is('STATUS: answer if the excerpts answer the question at least in part\n\nNo [1].', 'answer', 'No [1].', [1]);
is('STATUS: answer part\nДа [4, 5].', 'answer', 'Да [4][5].', [4, 5]);
is('**STATUS: answer**  \nДа [4].', 'answer', 'Да [4].', [4]);
is('STATUS: none if they do not.\nНет.', 'none', 'Нет.'); is('STATUS: answer (partial)\nДа.', 'answer', 'Да.'); is('STATUS: maybe\nx', null, 'maybe\nx');
is('STATUS: answer if the excerpts answer the question at least in part', 'answer', '');
// Неверный служебный флаг не должен менять смысл следующего предложения.
is('STATUS: yes\nIt is impossible [1].', null, 'It is impossible [1].', [1]);
is('**STATUS: NO**\r\n\r\nYes, use this [2].', null, 'Yes, use this [2].', [2]);
is('STATUS: yes', null, '');
is('STATUS: Yes, it works [1].', null, 'Yes, it works [1].', [1]);
is('STATUS: answer\nNo\nSee [1].', 'answer', 'No\nSee [1].', [1]);
is('Yes\nSee [1].', null, 'Yes\nSee [1].', [1]);
// Ответ в одной строке со статусом не теряется, даже короткий
is('STATUS: answer No, it cannot [1].', 'answer', 'No, it cannot [1].', [1]); is('STATUS: answer. Да\nПотому что [2].', 'answer', 'Да\nПотому что [2].', [2]);
is('STATUS: none No', 'none', 'No'); is('STATUS: Нет, нельзя [1]', null, 'Нет, нельзя [1]', [1]);
// Номера в обратных кавычках
is('Токен.  \n  `[4]`\n\nПуть `[1]`.', null, 'Токен.  \n  [4]\n\nПуть [1].', [4, 1]);
is('A `[1, 2]`, B `[2][3]`, C `[4], [5]`, D ``[1]``, E `【2†source】`', null, 'A [1][2], B [2][3], C [4], [5], D [1], E [2]', [1, 2, 3, 4, 5]);
assert.deepEqual(is('A `[9]` B [7].', null, 'A B.', []).dropped, [9, 7]); assert.deepEqual(is('A `[3]`.', null, 'A.', [], 2).dropped, [3]);
// Остальной код не меняется
for (const code of ['`photo[2]`', '`result[1].id`', '`[0]`', '`[`', '`["a"]`', '`[1, x]`', 'Escape `_ * [ ] ( ) ~ > # + - = | { } . !` and `` ` ``']) is(code, null, code);

// Имена, которых не было в тексте для модели. Первый случай встретился в контрольном прогоне
const known = ['approveChatJoinRequest\nchat_join_request | ChatJoinRequest | …', 'Есть ли sendFoo?'];
assert.deepEqual(unknownNames('`approveChat_join_request`, `approveChatJoinRequest(chat_join_request)`', known), ['approveChat_join_request']);
assert.deepEqual(unknownNames('`sendFoo` нет, `approvechatJoinRequest` дважды: `approvechatJoinRequest`', known), ['approvechatJoinRequest']); // имя из вопроса не считаем, регистр важен
assert.deepEqual(unknownNames('Код на JavaScript, `payload`, `true`, `multipart/form-data`, `_`', known), []); // вне кавычек и одиночные слова не сверяем

// Сообщения
const src = [1, 2, 3].map((n) => ({ n, title: n === 2 ? 'A <b> & "c"' : `s${n}`, url: `https://core.telegram.org/bots/api#s${n}` }));
assert.equal(markup('Use `a<b` & **bold** [1].\n* one [2]\n- two [9]', src), 'Use <code>a&lt;b</code> &amp; <b>bold</b> <a href="https://core.telegram.org/bots/api#s1">[1]</a>.\n• one <a href="https://core.telegram.org/bots/api#s2">[2]</a>\n• two [9]');
// Адреса из текста модели не становятся ссылками
assert.equal(markup('См. https://evil.example/x?a=1&b=2 и [тут](t.me/evil), `https://ok.example`', src), 'См. <code>https://evil.example/x?a=1&amp;b=2</code> и [тут](<code>t.me/evil</code>), <code>https://ok.example</code>');
assert.equal(markup('<a href="x">\u00000\u0000 `` ` ``', src), '&lt;a href=&quot;x&quot;&gt;0 <code>`</code>');
const view = (raw, lang = 'ru') => answer(lang, parseReply(raw, 3), src);
assert.match(view('STATUS: answer\nДа [2].').plain, /^Да \[2\]\.\n\nИсточники:\n\[2\] A <b> & "c": https:\S+#s2$/); assert.match(view('STATUS: answer\nДа [2].').html, /\[2\] <a href="https:\S+#s2">A &lt;b&gt; &amp; &quot;c&quot;<\/a>$/);
assert.match(view('STATUS: none\nNo [1].', 'en').plain, /Similar sections, but they may not have the answer:\n\[1\][^]*\[3\]/); assert.match(view('STATUS: answer\nДа.').plain, /не указала источник[^]*\[1\][^]*\[3\]/);
assert.match(answer('ru', { ...parseReply('STATUS: answer\nДа [2].', 3), unknown: ['a_b', 'cD'] }, src).plain, /^Да \[2\]\.\n\n⚠️ Этого нет в тексте[^\n]*: a_b, cD\n\nИсточники:/);
assert.match(found('ru', src, { semantic: true, queued: true }).plain, /^Нашёл разделы, готовлю/); assert.match(found('en', src, { semantic: false, queued: true }).plain, /^Search by meaning is unavailable[^]*preparing/);
assert.match(failed('ru', src, { semantic: true }).plain, /^Подготовить ответ не удалось/);
console.log('Разбор ответа и сообщения: проверено');
