# Does Hybrid Search Actually Beat Vector Search?

> **Draft.** Written before the two lists were merged on any question. Blocks marked "To fill in" wait for that run.

In the [first article](../hybrid-search-on-telegram-serverless/README.md) I checked that a Telegram bot can run hybrid search over the Bot API docs fast enough. I left one question open: would it find `sendMediaGroup` if someone asked how to send a few photos as one album?

It does, and vector search alone is enough. For "I want to send five photos as a single grouped post instead of five messages. How?", the `sendMediaGroup` section came first by meaning. Keyword search put it fifth, below three FAQ answers and the section on sending files.

So does the bot need keyword search at all? It costs time on every request, and merging can push a good result down. I tested both searches on 18 questions, then merged the lists.

> **To fill in:** the result in two sentences. Hit@5 for the three methods and which one the bot will use for now.

## 18 questions, 675 sections

The corpus is the [Bot API](https://core.telegram.org/bots/api) reference, version 10.5, and the [Bots FAQ](https://core.telegram.org/bots/faq). That's 675 sections, cut into 902 chunks of up to 1,200 characters. Search runs over chunks, but I score sections, because a section is what the bot will link to. Each section takes the place of its best chunk, so a long one can't fill the list.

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

Qwen found one more, and the bot will still use bge-m3. Before the run I had decided to switch only for a lead of at least two questions, because a lead of one on a set this small could easily flip. The two models cost the same, bge-m3 had a lower median response time in an earlier test, and it doesn't need an instruction added to each question.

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

That cuts both ways. It lifts sections both methods found. It also pushes down a section that only one method found, however sure that method was. One development question asks whether an 8 MB photo can be sent as a link. Vector search puts the right section first, and it isn't in the keyword list at all. Every section that appears in both lists will move above it, and five of those are enough to push it out of the first five.

## What I could work out before the run

The formula and the two sets of lists already limit what merging can do here.

- **Four questions can't change.** Their keyword list is empty, so the merged list is the vector list.
- **One more can't be fixed.** For a question about error 429, the right section is ninth by meaning and missing from the keyword list. A section from one list never rises above its place in it.
- **One can be gained.** That's `callback_data`: fourth by keywords, just outside the first 20 by meaning.
- **The other 12 can only be kept or lost.** Vector search already has them in the first five.

So hybrid search could reach 16 of 18 at most, against 15 for vectors. The best possible result was one extra question. What this set can really show is how many good results merging loses.

All of this came from two saved lists. If you're about to add hybrid search, try it first: take the questions vector search misses and look for the right section in both candidate lists, all 20 places of each. If neither list has it, merging can't help. If it's in both but below fifth place, merging might still lift it into the first five.

I also fixed the [rule for choosing](../../experiments/iteration-3/README.md) (in Russian) before merging anything. Hybrid search becomes the bot's default only if it finds more than vectors alone, stays under 500 ms at p95 and fails in no more than 1% of searches. The 500 ms cover the search itself, with the question's vector already computed, because both methods wait for the same model call. The time and error limits have to hold both one search at a time and five at once. Otherwise the bot uses the simpler method.

## What merging did

> **To fill in after the run:**
>
> - A row for hybrid search next to the table above.
> - One question worked out by hand down to fifth place.
> - Every question gained or lost, and which sections moved above the right one. If nothing was lost, say so.
> - Whether the result for `callback_data` depends on how ties are broken.

## What it costs in time

These numbers come from the test bot, with the real docs and vectors. Each column is 100 searches from a Telegram Desktop Mini App. The two search rows include [unusual waiting time](../../docs/benchmark.md) (in Russian), as in the first article.

| p95, ms | One at a time | Five at once |
|---|---:|---:|
| Turning the question into a vector | 590 | 513 |
| Vector search with the vector ready | 42 | 52 |
| Keyword search | 28 | 32 |

The outside model takes most of the time. All 200 calls succeeded, and the slowest took 1,048 ms.

> **To fill in after the run on the platform:** the cost of hybrid search over vectors alone, measured inside the same requests, and whether it passed the 500 ms and 1% limits.

## What the bot will use

> **To fill in:** the choice under the rule above and what would change it.

This is a choice for one bot, made on development questions. The 60 locked questions will get one run at the end, with all three methods and the same settings. I'd trust that test more, because those questions played no part in choosing the model or the settings. They're synthetic too, so it still won't show how the bot does with real users. The third article will cover it.

You can recompute the quality tables from the saved lists, without a Telegram account or keys. The output is in Russian.

```sh
git clone https://github.com/No148/telegram-serverless-rag.git
cd telegram-serverless-rag/experiments/iteration-2
node report.mjs --dev ../iteration-1/data/dev.jsonl
```

The repository has the [ranked lists](../../experiments/iteration-2/results/dev), the [timing data](../../experiments/iteration-2/results/stand-page.jsonl) and a [longer report in Russian](../../experiments/iteration-2/README.md).

If you run hybrid search, how many of your questions does only the keyword half find?

*I built this project with AI agents, including the code, the questions, the benchmark and this article. I discussed and approved the decisions, and the numbers were rechecked against the raw results.*
