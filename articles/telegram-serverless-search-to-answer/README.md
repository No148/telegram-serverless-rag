# Hybrid Search Found the Right Docs for 44 Questions. My Telegram Bot Passed 26.

I ran my Telegram bot's answer code twice on a question about approving a chat join request. It cited the right page both times.

On the first try it told me to call `approveChatJoinRequest`. On the second it told me to call `approveChat_join_request`.

The second spelling looks plausible. It's a splice of the real method name and the update field `chat_join_request`. Try calling it and you've got a bug to track down.

I'd been trying to get the right page to rank first. Both vector and hybrid search already did.

![Of 54 answerable questions, 45 had a hit, 44 had all required sections, 43 had the evidence in the prompt and 26 passed twice.](evidence.svg)

## What I changed my mind about

I built a Telegram bot and a Mini App that answer programming questions in English and Russian. The source material is the English Bot API documentation and the Bots FAQ, split into 902 chunks across 675 sections. Search runs inside Telegram Serverless. Cloudflare Workers AI embeds the question and generates the answer.

In [part two](../does-hybrid-search-beat-vector-search/README.md), I left hybrid search out. Combining keyword and vector rankings had tied vector search on 18 development questions. Both found a relevant section in the first five for 15 questions.

A reader pointed out the problem with that score. Suppose a developer wants to move a bot to a local Bot API server. The documentation explains which webhook addresses work there. A different section tells you to call `logOut` before moving. Find either and you get a hit. Omit the second and the developer may lose updates.

So I changed the deciding metric **after seeing the development results, before opening the holdout**. For each required fact, at least one section supporting it had to make the top five. That left vector search ahead 15 to 13 on development data. I committed the [rule](../../experiments/iteration-6/README.md) and kept the search settings fixed. Hybrid had to beat vector search on coverage and pass the existing speed and error checks.

In the holdout, vector search ranked the local server section second and `logOut` tenth. The hybrid ranked them second and fourth.

## Does the type of query matter?

There were 60 new questions. Six required a refusal, so I scored search on the other 54. I classified the wording before looking at the rankings. Each cell below counts questions with at least one relevant section in the first five, also known as Hit@5.

| Question | Keyword (BM25) | Vector (BGE-M3) | Hybrid (RRF) |
|---|---:|---:|---:|
| An API name or code alone | No examples | No examples | No examples |
| A question including a name or code | 18/20 | 20/20 | 20/20 |
| A task in ordinary language | 7/34 | 26/34 | 25/34 |
| **Any relevant section** | **25/54** | **46/54** | **45/54** |
| **Sections covering every fact** | **25/54** | **43/54** | **44/54** |

BM25 scored higher on questions with names. Language and task difficulty also varied. I wouldn't route by syntax alone, especially for bare names like `sendPhoto`.

All three hybrid gains in complete coverage came from ordinary language questions. One involved making a button red. The section on `InlineKeyboardButton` ranked sixth by keyword and twentieth by vector similarity. Neither position would have put that section in the prompt.

Reciprocal rank fusion (RRF) gives each section a contribution from each list where it appears, up to rank 20. For that button the arithmetic was

```text
1 / (60 + 6) + 1 / (60 + 20) = 0.02765
```

Even first place in just one list gets only 0.01639. The button section went to first, and the model correctly suggested `style="danger"` both times. BM25 also had a valid alternative, `KeyboardButton`, in third place.

For a vote already underway, `stopPoll` went from third in vector search to sixth after fusion. The model saw how to create a closed poll and missed how to stop a live one.

Three gains, two losses. That one-question margin picks hybrid under my rule. It's a thin basis for predicting what will work on your traffic.

## A section can be right and the prompt can still be wrong

I checked the actual text sent to Gemma 4 26B A4B IT. The bot sends a whole section up to 3,600 characters. For longer sections it takes the best matching chunk.

For an invoice question, all three methods put `sendInvoice` first. The chunk the hybrid picked started partway down the parameter table, at `protect_content`. The row for `payload` was missing. Another excerpt described a similar field on a different object. The model declined to give a size for the requested method.

That explains the drop from 44 complete sets of sections to 43 complete prompts. If I were debugging this from links alone, I'd have blamed the model.

The bigger loss happened next. I ran each question twice against the same five sources. A pass required every annotated detail, supporting citations, the right language and no unsupported claims. **26 of 54 passed twice.** Three more passed once. Even with complete evidence, ten individual replies refused to answer.

That's a demanding test. A correct default of `300` lost credit for omitting seconds. A webhook reply started with “yes” and then correctly explained why the caller couldn't know whether the request succeeded. I counted the contradiction as an error. Those two failures deserve very different fixes.

Five of the six out-of-scope questions got an acceptable refusal twice. On the sixth the model declined, then used a language parameter outside the allowed scope of the answer.

## What fits inside Telegram Serverless?

[Telegram Serverless](https://core.telegram.org/bots/serverless) runs JavaScript in V8 without npm packages, a filesystem or `setTimeout`. Failed tasks get no automatic retry. I [measured the following limits](../../docs/benchmark-results.md) in December 2026. Recheck them on your deployment.

| What I measured | What I changed |
|---|---|
| About 3 seconds of wall time in a handler or Mini App endpoint, about 30 in a task | Send sources first. Generate in a task and edit the message. |
| Roughly 1 second of JavaScript CPU time. A 120 MB allocation passed, 128 MB failed. | Keep vectors in SQLite and read them in blocks. |
| A 1.9 MB query result came back. A 2 MB result hung until termination. | Read 256 vectors of 1,024 floats per query, exactly 1 MiB. |
| Creating an FTS5 table failed. | Store one posting list per word and score BM25 in JavaScript. |

In [earlier platform tests](../../experiments/iteration-3/README.md), hybrid search with a ready vector took 60 ms at p95 sequentially and 67 ms in batches of five, with zero errors in 200 searches. The 120 generation requests went from my computer to Cloudflare. Median latency was 1.90 seconds, p95 was 4.85 and the slowest took 16.39. **Nineteen calls took longer than the entire three-second handler window.**

The bot stops waiting after 20 seconds. It schedules two delivery checks, at 45 seconds and five minutes. If a reply was saved but delivery failed, the check can send the saved text without paying for another generation.

Generation used an estimated 2,059 of [Cloudflare’s 10,000 free daily neurons](https://developers.cloudflare.com/workers-ai/platform/pricing/), excluding embeddings. The new code caps each Telegram account at ten new questions a day across both interfaces. An atomic counter runs after duplicate detection and before embedding. The bot separately reserves generation costs against a shared 9,000-neuron budget.

## A privacy bug you can test in a minute

Write a random marker in your Mini App, switch Telegram accounts on the same phone and read it back. On my Honor phone running Android 17 and Telegram 13.4.6, the second account could read the first account's `localStorage` marker.

| Storage | Second account on Android | First account on Windows |
|---|---|---|
| localStorage | Saw the marker | Separate copy |
| DeviceStorage | Empty | Separate copy |
| CloudStorage | Empty | Same marker |

I only tested account switching on that Android phone. I keep question text out of `localStorage`. A user ID in the key prevents mix-ups, but the page can still read every key.

For synced history I use [CloudStorage](https://core.telegram.org/bots/webapps#cloudstorage). Its docs say 4,096 characters per value. In [my test](../../experiments/iteration-0/results/step9-storage.jsonl), 4,096 ASCII characters worked, as did 2,048 Cyrillic letters. One more of either failed. I size writes in UTF-8 bytes and treat a timeout as an unknown outcome.

## What I'd debug first

Save the rank, the exact excerpt and the displayed answer together. That's what the new “Why this result?” screen lets me inspect. Next I'd test keeping parameter rows with their method and checking generated API names against the retrieved text.

The questions were model-written from documentation. Codex graded the replies with human decisions on disputed cases. There were no user sessions, and I only generated answers for the selected search method. I can't tell you how many developers finished their task or whether switching to hybrid improved their answers.

You can [check the rankings and counts offline](../../experiments/iteration-6/README.md). The questions and raw replies stay private. The bot remains owner-only. The new search and limits have passed local tests and await deployment.
