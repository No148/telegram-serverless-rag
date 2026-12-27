# I Built Hybrid Search for My Telegram Bot. Then I Left It Out.

In my [first article](https://dev.to/no148/can-telegram-serverless-handle-hybrid-search-4ao5), I showed that hybrid search was fast enough to run on Telegram Serverless. I also gave an example of a question I hadn't actually tried.

> How do I send a few photos as one album?

A reader on [AI Lounge](https://ai.lounge.ai/p/can-telegram-serverless-handle-hybrid-search-dec-26-2026#c-526e1c75-486f-411e-8f9d-539f56bc35e9) asked me to try those exact words on the real Bot API docs and post a screenshot, right or wrong. Here it is.

![The bot recommends sendMediaGroup for an album of 2 to 10 items and cites the method as source 1.](images/album.png)

The bot recommended `sendMediaGroup`. The little `[1]` next to the method name tells you something about the search, too. The bot numbers sources in the order it retrieves them, so that section came first.

The bot found that section using vector search alone. Keyword search alone would have missed it. For the same words, it puts `sendMediaGroup` sixth, below five FAQ answers, and the bot passes only five sections to the model.

I'd built hybrid search on a test bot, but by the time I took this screenshot, I'd already decided to leave it out of the bot you see here.

Why leave it out? I tested keyword and vector search on 18 questions, then merged the two lists for each one.

Hybrid search got a right section into the first five for 15 questions, the same 15 that vector search found. In two of them it also pushed out a second section that the full answer needed.

Merging was cheap, about 11 ms per search at the median. The harder question was what I got for those 11 ms.

## 18 questions, 675 sections

The corpus is the [Bot API](https://core.telegram.org/bots/api) reference, version 10.5, and the [Bots FAQ](https://core.telegram.org/bots/faq). That's 675 sections, cut into 902 chunks of up to 1,200 characters. Search runs over chunks, but I score sections, because a section is what the bot links to. Each section takes the place of its best chunk, so a long one can't fill the list.

There are 20 development questions, half in Russian and half in English. The docs are only in English. For 18 of the questions, every fact in the answer is labeled with the sections that contain it. The other two have no answer in the docs, and I count them separately.

The main metric is **Hit@5**, the number of questions with at least one labeled section in the first five results.

Some limits to keep in mind:

- An AI model wrote the questions and the labels. None of the questions came from real users.
- A model also rechecked the labels, going through 144 question and section pairs with the method names hidden. It had already seen some of the rankings, so the check wasn't fully blind. No labels changed.
- One question is 5.6 percentage points. I give counts and don't claim that one method is better in general.
- Another 60 questions are locked until the end of the project. Nothing here has been tried on them.

## Keywords and vectors, one at a time

| Method | Hit@5, of 18 | Russian, of 9 | English, of 9 |
|---|---:|---:|---:|
| Keywords (BM25) | 11 | 3 | 8 |
| Vectors, bge-m3 | 15 | 6 | 9 |
| Vectors, qwen3-embedding-0.6b | 16 | 7 | 9 |

Qwen found one more, and the bot still uses bge-m3. Before the run I had decided to switch only for a lead of at least two questions, because a lead of one on a set this small could easily flip. The two models cost the same, bge-m3 had a lower median response time in an earlier test, and it doesn't need an instruction added to each question.

Three questions show how the methods differ. All three were asked in Russian, and I quote translations.

**What is the maximum size of `callback_data` in a button below a message?** Keyword search put the right section, `InlineKeyboardButton`, fourth. The parameter name is in the question, and only four sections matched at all. With bge-m3 the section came 21st. `answerCallbackQuery` and `CallbackQuery` were both in the first three. They're about what happens after the button is pressed.

**The bot in a group reacts only to commands and replies to it, but it needs to read all messages from people. What should I change?** The Russian question has no Latin letters or digits, and the docs have no Cyrillic, so keyword search returned nothing. bge-m3 put the right FAQ answer second. Four of the nine Russian questions have an empty keyword list for this reason.

**After a button below a message is pressed, the user sees a loading indicator spinning for a long time. How do I remove it?** Neither method had the right section in its first 20. The answer is a note at the end of `CallbackQuery`, and bge-m3 ranked that section 73rd. Merging can't bring back what neither list contains.

The two questions without an answer are a different problem. Keyword search returned nothing for one about aiogram and Redis. Vector search always returns something. For "Which method returns the full list of members of a group?", its best match scored 0.537. For the spinner question, which does have an answer, the best match scored 0.520. A simple cutoff on that score wouldn't separate the two.

## How merging works

I use reciprocal rank fusion, or RRF. It ignores the scores and looks only at places. A section gets `1 / (60 + place)` from each list that contains it, and the two numbers are added up. I take the first 20 sections from each list and didn't tune the 60.

| Place by keywords | Place by vectors | Score |
|---:|---:|---:|
| 3 | 3 | 0.0317 |
| 20 | 20 | 0.0250 |
| 1 | not in the list | 0.0164 |

With 20 places and a constant of 60, agreement always wins. Even a section that comes last in both lists beats one that comes first in only one of them.

That cuts both ways. It lifts sections both methods found. It also pushes down a section that only one method found, however sure that method was. One development question asks whether an 8 MB photo can be sent as a link. Vector search puts the right section first, and it isn't in the keyword list at all. Any section that appears in both lists would move above it, and five of those would be enough to push it out of the first five.

## What I could work out before the run

The formula and the two sets of lists already limit what merging can do here.

- **Four questions can't change.** Their keyword list is empty, so the merged list is the vector list.
- **One more can't be fixed.** For a question about error 429, the right section is ninth by meaning and missing from the keyword list. A section from one list never rises above its place in it.
- **One can be gained.** That's `callback_data`: fourth by keywords, just outside the first 20 by meaning.
- **The other 12 can only be kept or lost.** Vector search already has them in the first five.

So hybrid search could reach 16 of 18 at most, against 15 for vectors. The best possible result was one extra question. What this set can really show is how many good results merging loses.

All of this came from two saved lists. If you're about to add hybrid search, try it first: take the questions vector search misses and look for the right section in both candidate lists, all 20 places of each. If neither list has it, merging can't help. If it's in both but below fifth place, merging might still lift it into the first five.

I also fixed the [rule for choosing](https://github.com/No148/telegram-serverless-rag/blob/main/experiments/iteration-3/README.md) (in Russian) before merging anything. Hybrid search becomes the bot's default only if it finds more than vectors alone, stays under 500 ms at p95 and fails in no more than 1% of searches. The 500 ms cover the search itself, with the question's vector already computed, because both methods wait for the same model call. The time and error limits have to hold both one search at a time and five at once. Otherwise the bot uses the simpler method.

## What merging did

| Method | Hit@5, of 18 | All facts in the first five, of 18 |
|---|---:|---:|
| Keywords (BM25) | 11 | 10 |
| Vectors, bge-m3 | 15 | 15 |
| Hybrid (RRF) | 15 | 13 |

By Hit@5, nothing was gained over vectors and nothing was lost.

The test set had its own version of the album question, worded differently from the one in the screenshot.

> I want to send five photos as a single grouped post instead of five messages. How?

Vector search put `sendMediaGroup` first. Keyword search put it fifth. Here's the merged ranking worked out by hand.

| Place | Section | Keywords | Vectors | Score |
|---:|---|---:|---:|---|
| 1 | `sendMediaGroup` | 5 | 1 | 1/65 + 1/61 = 0.03178 |
| 2 | Sending files | 3 | 3 | 1/63 + 1/63 = 0.03175 |
| 3 | `sendLivePhoto` | 7 | 4 | 1/67 + 1/64 = 0.03055 |
| 4 | FAQ: My bot is hitting limits | 1 | – | 1/61 = 0.01639 |
| 5 | `sendPhoto` | – | 2 | 1/62 = 0.01613 |

The right section stayed first. But `sendPhoto` dropped from second to fifth, below an FAQ answer about rate limits. It only made fifth because of a tie: another FAQ answer had the same score, and my rule puts the section that's higher by meaning first.

**The one possible gain didn't happen.** For `callback_data`, the right section moved up to eighth. Three sections from both lists went above it, and so did the first four from the vector list. Breaking ties the other way wouldn't have brought it into the first five.

**The losses were in a stricter count.** Hit@5 needs only one right section. Some answers need two facts, and I also count the questions where every fact is covered by the first five. There hybrid search lost two:

- **The 8 MB photo.** The answer is that a link won't work and an upload will. `sendPhoto` stayed first, because the two lists had no section in common. But the section with the limit for links fell from fourth to seventh. Three sections from the keyword list slipped in between, and all that list had to go on was the digit 8.
- **Someone leaves a group.** The question asks how to turn on these updates and which field shows the new status. `Update`, which covers the first part, rose from second to first. `ChatMemberUpdated`, which has the field, fell from third to seventh.

That second question also shows how one number can mislead. MRR@10, which rewards putting the first right section higher, went up from 0.687 to 0.715, mostly because `Update` moved to first place. By that metric hybrid search looks better, on a question where it lost half the answer.

## What it costs in time

These numbers come from the test bot, with the real docs and vectors. Each column is 100 searches from a Telegram Desktop Mini App. The vector and hybrid rows include [unusual waiting time](https://github.com/No148/telegram-serverless-rag/blob/main/docs/benchmark.md) (in Russian), as in the first article.

| p95, ms | One at a time | Five at once |
|---|---:|---:|
| Turning the question into a vector | 457 | 459 |
| Vector search, vector ready | 48 | 54 |
| Hybrid search, vector ready | 60 | 67 |
| What hybrid adds | 14 | 15 |

Every request ran both searches and the merge one after another, and I timed each stage. So the vector and hybrid rows describe the same 100 requests, and a slow model call can't favor either one. The last row is keyword search, fetching its texts and merging. Its median was 11 ms in both runs. Percentiles don't add up, so it isn't the exact difference between the two rows above it.

Both methods passed the limits easily, with no errors in 200 searches. The outside model takes most of the time: with that call included, p95 was close to 500 ms for both. All 200 calls succeeded, and the slowest took 785 ms. In an earlier run the same day it was slower, with a p95 of 590 and 513 ms.

## What the bot uses now

Vector search, for now. Hybrid search had to find more questions than vectors alone, and it tied. Time didn't decide anything: 11 ms wouldn't have been a reason to skip it.

Keyword search stays as a backup. When the outside model doesn't answer, there's no vector to search with, and a question with a method name in it can still get a useful result.

I also wrote down some changes I didn't try: a different constant, giving vectors more weight, or taking fewer keyword results. With one question to gain, tuning them here would only have meant fitting `callback_data`.

This is a choice for one bot, made on development questions. The 60 locked questions will get one run at the end, with all three methods and the same settings. I'd trust that test more, because those questions played no part in choosing the model or the settings. They're synthetic too, so it still won't show how the bot does with real users. The third article will cover it.

You can merge the saved lists and recompute the tables without a Telegram account or keys. The output is in Russian.

```sh
git clone https://github.com/No148/telegram-serverless-rag.git
cd telegram-serverless-rag/experiments/iteration-3
node fuse.mjs --dev ../iteration-1/data/dev.jsonl
node report.mjs --dev ../iteration-1/data/dev.jsonl
```

The repository has the [separate lists](https://github.com/No148/telegram-serverless-rag/tree/main/experiments/iteration-2/results/dev), the [merged ones](https://github.com/No148/telegram-serverless-rag/blob/main/experiments/iteration-3/results/dev/rrf.jsonl), the [timing data](https://github.com/No148/telegram-serverless-rag/blob/main/experiments/iteration-3/results/stand-page.jsonl) and longer reports in Russian on [the two methods](https://github.com/No148/telegram-serverless-rag/blob/main/experiments/iteration-2/README.md) and [merging](https://github.com/No148/telegram-serverless-rag/blob/main/experiments/iteration-3/README.md).

If you run hybrid search, how many of your questions does only the keyword half find?

*I built this project with AI agents, including the code, the questions, the benchmark and this article. I discussed and approved the decisions, and the numbers were rechecked against the raw results.*
