// Копия data/corpus20.json для проверок ответа бота.
export const DOCS = [
 [
  1,
  "sendMessage",
  "Use this method to send text messages. On success, the sent Message is returned."
 ],
 [
  2,
  "ResponseParameters",
  "Describes why a request was unsuccessful. retry_after: in case of exceeding flood control, the number of seconds left to wait before the request can be repeated."
 ],
 [
  3,
  "Broadcasting to users",
  "My bot is hitting limits, how do I avoid this? Avoid sending more than one message per second. Eventually you will begin receiving 429 errors."
 ],
 [
  4,
  "BusinessConnection",
  "Describes the connection of the bot with a business account. The bot can act on behalf of the business account."
 ],
 [
  5,
  "business_connection_id",
  "Unique identifier of the business connection on behalf of which the message will be sent."
 ],
 [
  6,
  "setWebhook",
  "Specify a URL and receive incoming updates via an outgoing webhook. If the request is unsuccessful, we will retry after a reasonable amount of attempts."
 ],
 [
  7,
  "getUpdates",
  "Use this method to receive incoming updates using long polling. Returns an Array of Update objects."
 ],
 [
  8,
  "deleteWebhook",
  "Use this method to remove webhook integration if you decide to switch back to getUpdates."
 ],
 [
  9,
  "InlineKeyboardMarkup",
  "This object represents an inline keyboard that appears right next to the message it belongs to."
 ],
 [
  10,
  "callback_query",
  "This object represents an incoming callback query from a callback button in an inline keyboard."
 ],
 [
  11,
  "answerCallbackQuery",
  "Use this method to send answers to callback queries sent from inline keyboards."
 ],
 [
  12,
  "sendPhoto",
  "Use this method to send photos. The photo must be at most 10 MB in size."
 ],
 [
  13,
  "sendDocument",
  "Use this method to send general files. Bots can currently send files of any type of up to 50 MB in size."
 ],
 [
  14,
  "getFile",
  "Use this method to get basic information about a file and prepare it for downloading. Bots can download files of up to 20 MB in size."
 ],
 [
  15,
  "sendInvoice",
  "Use this method to send invoices. Payment provider token is obtained via BotFather."
 ],
 [
  16,
  "migrate_to_chat_id",
  "The group has been migrated to a supergroup with the specified identifier."
 ],
 [
  17,
  "Limits for groups",
  "In a group, bots are not able to send more than 20 messages per minute. After that a retry is needed, retry later."
 ],
 [
  18,
  "message_thread_id",
  "Unique identifier for the target message thread (topic) of the forum supergroup."
 ],
 [
  19,
  "allowed_updates",
  "A list of the update types you want your bot to receive. Specify message, callback_query to only receive updates of these types."
 ],
 [
  20,
  "error codes",
  "Too Many Requests: retry after 35. The error 429 contains retry_after in parameters."
 ]
];
