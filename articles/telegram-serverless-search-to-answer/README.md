# Did Search Fail, or Did My Telegram Bot Get the Answer Wrong?

I ran my Telegram bot’s answer code twice on a question about approving a chat join request. It cited the right section both times.

On the first try it told me to call `approveChatJoinRequest`. On the second it told me to call `approveChat_join_request`. That second spelling looks like a splice of the real method name and the update field `chat_join_request`. Try calling it and you’ve got a bug to track down.

Another answer failed too. It correctly explained that a file upload requires `multipart/form-data` and won’t work with `application/json`. Exactly the advice I’d give.

My scorecard treated both questions as failures. Which one would you spend time fixing?

![Of 54 answerable questions, 43 had complete evidence in the prompt. 26 passed the original test twice. A later review would accept eight more, bringing the estimate to 34.](evidence.svg)

## What I changed before the test

The bot and its Mini App answer questions in English and Russian using the English Bot API documentation and Bots FAQ. Search runs on Telegram Serverless over 902 chunks from 675 sections. Cloudflare Workers AI embeds the question and generates the answer.

In [part two](../does-hybrid-search-beat-vector-search/README.md), I left hybrid search out. Vector search and hybrid search each found at least one relevant section in the first five for 15 of 18 development questions. That’s Hit@5.

A reader pointed out a problem. Suppose you’re moving a bot to a local Bot API server. One section explains which webhook addresses work there. Another tells you to call `logOut` before moving. You can get a hit and still miss a step that matters for receiving updates.

I changed the deciding metric **after seeing the development results, before opening the holdout**. Each required fact needed a supporting section in the first five. That put vector search ahead 15 to 13 on development data. I committed the [selection rule](../../experiments/iteration-6/README.md) and kept the search settings fixed.

On the held-out migration question, vector search ranked the local server section second and `logOut` tenth. Hybrid ranked them second and fourth. **Both generated replies still failed the original test.** They explained HTTP and `logOut` but omitted explicit confirmation that a local IP address works.

## Does the type of query matter?

Of 60 new questions, six called for a refusal. Codex classified the wording before retrieval. The first four rows show Hit@5 for the 54 answerable questions.

| Question | BM25 keywords | BGE-M3 vectors | Hybrid |
|---|---:|---:|---:|
| Includes an API name or code | 18/20 | 20/20 | 20/20 |
| Plain Russian | 0/16 | 14/16 | 14/16 |
| Plain English | 7/18 | 12/18 | 11/18 |
| **Any relevant section** | **25/54** | **46/54** | **45/54** |
| **Sections covering every fact** | **25/54** | **43/54** | **44/54** |

BM25’s 7/34 on ordinary language hides a language mismatch. All seven hits came from English questions. With Russian wording and English docs, a shared identifier gives keyword search something to match. BM25 hit 10 of 11 Russian questions containing one. Task difficulty also varied. The sample contained no bare names like `sendPhoto`.

All three hybrid gains in complete coverage came from ordinary language questions. One involved making a button red. `InlineKeyboardButton` ranked sixth by keyword and twentieth by vector similarity.

Reciprocal rank fusion (RRF) adds a contribution from each list where a section appears in the top 20. Here’s the score for that button.

```text
1 / (60 + 6) + 1 / (60 + 20) = 0.02765
```

Even first place in one list alone gets only 0.01639. The section went to first, and the model correctly suggested `style="danger"` twice. BM25 also had a valid alternative, `KeyboardButton`, in third place.

For a vote already underway, `stopPoll` slipped from third to sixth after fusion. The model saw how to create a closed poll and missed how to stop a live one.

Three gains, two losses. Hybrid passed the speed and error checks and won by one question under my rule. I generated answers only for hybrid. Whether vector search would have produced better replies remains open.

## Where did the evidence go?

The bot sends Gemma 4 26B A4B IT a whole section up to 3,600 characters. For longer sections it takes the highest-ranked chunk.

All three methods put `sendInvoice` first for an invoice question. The selected chunk started partway down the parameter table, at `protect_content`. The `payload` row was missing. The model declined to give a size for that parameter.

That’s how 44 complete sets of sections became 43 complete prompts. A log containing only URLs would have pointed me at the wrong problem.

## One set of replies, two ways to score it

I ran each question twice with the same five sources. The original rule required every annotated detail, supporting citations, the right language and no unsupported claims. **26 of 54 passed twice.** Three more passed once. Five of the six refusal cases passed twice, scored separately.

Afterwards, Claude reread the replies to the 17 questions with complete evidence that missed the two-pass cutoff and sorted them into groups.

| What happened in at least one reply | Questions |
|---|---:|
| The practical answer was right, but the reply broke the strict rule | 8 |
| The reply claimed the information was missing while citing the relevant fact | 5 |
| Other problems, including the invented method and a formatting error | 4 |

The upload answer lost credit because it didn’t explain that JSON works for other parameters. Giving those eight questions credit raises the estimate to **about 34/54**. That’s one model’s judgment call, made after the results were known. The original score stands.

The diagnosis flips. Eleven questions lacked evidence after retrieval and excerpt selection. With full evidence, 17 fell short under strict grading and nine under the looser reading. **Which stage looks worse depends on what you count as a good answer.**

Even those nine include application behavior. For a webhook question the model wrote `STATUS: yes` instead of `STATUS: answer`. My parser displayed “yes” above a correct negative explanation. I fixed the parser and replayed the saved outputs locally. Only those two replies changed. Neither score includes the fix.

## What fits inside Telegram Serverless?

[Telegram Serverless](https://core.telegram.org/bots/serverless) runs JavaScript in V8 without npm packages, a filesystem or `setTimeout`. Failed tasks get no automatic retry. These are [December 2026 measurements](../../docs/benchmark-results.md) on my test bot. Recheck them on your deployment.

| What I measured | What I changed |
|---|---|
| About 3 seconds of wall time in a handler or Mini App endpoint, about 30 in a task | Send sources first. Generate in a task and edit the message. |
| Roughly 1 second of JavaScript CPU time. A 120 MB allocation passed, 128 MB failed. | Keep vectors in SQLite and read them in blocks. |
| A 1.9 MB query result returned. A 2 MB result hung until termination. | Read 256 vectors of 1,024 floats per query, exactly 1 MiB. |
| Creating an FTS5 table failed. | Store one posting list per word and score BM25 in JavaScript. |

In [earlier platform tests](../../experiments/iteration-3/README.md), hybrid search with a ready vector took 60 ms at p95 sequentially and 67 ms in batches of five. All 200 searches succeeded.

The 120 generation calls went from my computer to Cloudflare. Median latency was 1.90 seconds, p95 was 4.85 and the slowest took 16.39. **Nineteen calls exceeded the entire three-second handler window.** The bot stops waiting after 20 seconds. Delivery checks at 45 seconds and five minutes can resend a saved reply without another generation.

Generation used an estimated 2,059 of [Cloudflare’s 10,000 free daily neurons](https://developers.cloudflare.com/workers-ai/platform/pricing/), excluding embeddings. The new code allows ten new questions per Telegram account per UTC day across both interfaces. The counter runs after duplicate detection and before embedding. The shared generation budget is 9,000 neurons.

## Switch accounts before you trust local storage

On an Honor phone running Android 17 and Telegram 13.4.6, the second account read the first account’s `localStorage` marker. DeviceStorage came back empty. I keep question text out of `localStorage`. A user ID in the key prevents mix-ups, but the page can still read every key.

[Telegram documents CloudStorage per user](https://core.telegram.org/bots/webapps#cloudstorage). I saw the same marker on Android and Windows with one account. I deleted it before switching accounts, so that marker says nothing about isolation. A [separate snapshot](../../experiments/iteration-0/results/step9-storage.jsonl) remained visible to the first account and was absent for the second.

The docs say 4,096 characters per value. In [my test](../../experiments/iteration-0/results/step9-storage.jsonl), 4,096 ASCII characters worked, as did 2,048 Cyrillic letters. One more of either failed. I size writes in UTF-8 bytes.

## What this test can’t tell us

The questions were model-written from documentation. Codex graded the replies, and a human decided the disputed cases. The looser reading came from Claude. We ran no user sessions. We don’t know how often developers completed their tasks.

You can [check the rankings and counts offline](../../experiments/iteration-6/README.md). I’ve paraphrased several cases here. The full question set and raw replies remain private. The bot is owner-only. The changes were deployed after the test, on December 28, 2026.

## What I’d log next time

I started this series wondering whether I could run hybrid search on Telegram Serverless. I wanted a question like “How do I send a few photos as one album?” to lead to the same section as `sendMediaGroup`.

By the end, I was trying to figure out how my bot could cite the right section twice and turn `approveChatJoinRequest` into `approveChat_join_request` on the second try.

If I were building another RAG system tomorrow, I’d set up logging before trying a second search algorithm. For each test case, I’d keep the source rankings and exact excerpts alongside the model’s raw output and the displayed reply. Without those last two, I’d have blamed the model alone for that stray “yes” my parser let through.

When the bot gets an answer wrong, I want to see which step broke it.

*I built this project with AI agents, including the code, the questions, the benchmark and this article. I discussed and approved the decisions, and the numbers were rechecked against the raw results.*
