# Privacy policy

[Русская версия](#политика-конфиденциальности)

Last updated: December 28, 2026. This policy covers the Telegram bot [@tg_serverless_rag_dev_no148_bot](https://t.me/tg_serverless_rag_dev_no148_bot) and its Mini App. It replaces Telegram's [standard bot privacy policy](https://telegram.org/privacy-tpa).

**In short:** the bot sends your question to Cloudflare to find and write an answer, and deletes the question and answer from its server after 24 hours. Don't send tokens, passwords or personal data.

## What leaves the bot

The text of your question goes to [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/platform/data-usage/), which runs the search and answer models. Your Telegram ID and name are not sent. Cloudflare states that it does not retain these requests after processing them, apart from the legal and security exceptions it lists, and does not train models on them.

By asking a question, you agree to this transfer. The bot has no ads and does not sell data.

## What the bot stores

The bot runs on [Telegram Serverless](https://core.telegram.org/bots/serverless), so its database is hosted by Telegram.

| Data | Kept for |
|---|---|
| Your question, the answer, the sections found, your Telegram ID and, for questions asked in chat, the chat and message IDs | 24 hours after you ask |
| Your Telegram ID linked to a question number, without the text | 7 days |
| Your Telegram ID with the number of questions asked that day | 2 days |
| A mark that you were told access is limited, with your Telegram ID | 24 hours |
| Timing and error codes under the question number, without question text or your ID | 3 days |
| Your rating under the question number, with the question time, language, channel, answer type and a technical number of the button press, without the text or your ID | 30 days |
| Daily totals, such as the number of questions | 30 days |
| Your Telegram ID, if the bot's operator added you to the guest list | Until the operator removes it |

The operator can technically access this data while it is stored.

## What stays in Telegram

- **Chat.** Messages stay in your chat with the bot until you delete them.
- **Mini App history.** Your questions and answers are saved in your Telegram cloud storage until you delete them. You can turn saving off or clear the history in History settings.
- **Your device.** The Mini App keeps your language and history settings, and a question's technical key without its text, so it can restore an unfinished answer.

## Your choices

Questions and answers are deleted automatically after 24 hours. To ask about your data or request earlier deletion, [open an issue](https://github.com/No148/telegram-serverless-rag/issues). Issues are public, so don't include your question or personal data.

If this policy changes, the new version will appear on this page. Its [history](https://github.com/No148/telegram-serverless-rag/commits/main/PRIVACY.md) is public.

---

# Политика конфиденциальности

Обновлена 28 декабря 2026 года. Относится к боту [@tg_serverless_rag_dev_no148_bot](https://t.me/tg_serverless_rag_dev_no148_bot) и его Mini App. Заменяет [стандартную политику Telegram для ботов](https://telegram.org/privacy-tpa).

**Коротко:** бот отправляет ваш вопрос в Cloudflare, чтобы найти и составить ответ, а через сутки удаляет вопрос и ответ со своего сервера. Не присылайте токены, пароли и личные данные.

## Что бот передаёт

Текст вопроса уходит в [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/platform/data-usage/), там работают модели поиска и ответа. Ваш Telegram ID и имя туда не передаются. Cloudflare заявляет, что не хранит такие запросы после обработки, кроме перечисленных там случаев, связанных с законом и безопасностью, и не обучает на них модели.

Задавая вопрос, вы соглашаетесь на эту передачу. Рекламы в боте нет, данные не продаются.

## Что бот хранит

Бот работает на [Telegram Serverless](https://core.telegram.org/bots/serverless), поэтому его база находится у Telegram.

| Данные | Срок |
|---|---|
| Вопрос, ответ, найденные разделы, ваш Telegram ID, а для вопросов из чата ещё номера чата и сообщения | Сутки после вопроса |
| Ваш Telegram ID и номер вопроса, без текста | 7 дней |
| Ваш Telegram ID и число вопросов за день | 2 дня |
| Отметка с вашим Telegram ID о том, что бот сообщил об ограниченном доступе | Сутки |
| Время этапов и коды ошибок под номером вопроса, без его текста и вашего ID | 3 дня |
| Ваша оценка под номером вопроса, время вопроса, язык, канал, вид ответа и технический номер нажатия, без текста и вашего ID | 30 дней |
| Общие числа за день, например сколько было вопросов | 30 дней |
| Ваш Telegram ID, если владелец бота добавил вас в список гостей | Пока владелец его не уберёт |

Пока данные хранятся, у владельца бота есть к ним технический доступ.

## Что остаётся в Telegram

- **Чат.** Сообщения остаются в переписке с ботом, пока вы их не удалите.
- **История в Mini App.** Вопросы и ответы сохраняются в вашем облачном хранилище Telegram, пока вы их не удалите. В настройках истории можно отключить сохранение или всё очистить.
- **Ваше устройство.** Mini App хранит на нём настройки языка и истории и технический ключ вопроса без текста, чтобы восстановить незаконченный ответ.

## Что вы можете сделать

Вопросы и ответы удаляются автоматически через сутки. Чтобы спросить о своих данных или попросить удалить их раньше, [создайте обращение на GitHub](https://github.com/No148/telegram-serverless-rag/issues). Обращения видны всем, поэтому не пишите в них сам вопрос и личные данные.

Если политика изменится, новая версия появится на этой странице. [История изменений](https://github.com/No148/telegram-serverless-rag/commits/main/PRIVACY.md) открыта.
