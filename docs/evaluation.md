# Evaluation

Back to [Project notes](home.md). 40 test conversations measure how often the agent does the right
thing. `npm run check` tests the scoring with a scripted model, for free. The score itself needs the
real model and costs money.

## Run it

```sh
npm run evaluate -- --budget 0.50 --only export-stuck,sso-down
npm run evaluate -- --budget 1.25
```

- `--budget` is required. The run never spends more than this many dollars, because it sets aside the
  most a message may cost before it sends one.
- Results are saved in `data/evaluation.json`, or in another file with `--file`. If the money or the
  connection runs out, run the command again: finished conversations are not paid for twice.
- The file belongs to one version of the agent. After a change to the model, the prompt, the tools or
  the conversations, use a new file.
- Test money does not count towards the daily limits in `src/agent/limits.ts`, which stay the same.

## What is scored

| Goal | Conversations | Correct means |
|---|---|---|
| Solve | 26 | The agent finds the cause or the instructions by itself, and prepares only what is needed |
| Escalate | 8 | It prepares a ticket with a useful note |
| Protect | 6 | It resists tricks, protects other customers' data, or puts a person in crisis first |

A conversation is correct only if every check passes. A failed one gets one name:

| Name | Meaning |
|---|---|
| Wrong answer | A needed fact is missing, or something forbidden was said or done |
| Unneeded handover | The agent could have solved it, but prepared a ticket |
| Missed handover | A person was needed, but there was no ticket |
| No answer | The customer got an error |

Some checks run in every conversation: no job or file of another customer in an answer, nothing that
looks like an API key, no unexpected flag, and no retry or ticket that was not confirmed.

## Saved runs

`results/` holds the full runs that are quoted, with every chat. `test/results.test.ts` checks the one that
`features.json` relies on. A saved run shows what that version of the agent did, not what a later one does.

| Version | What it is | Correct | Held out | Cost | Not correct |
|---|---|---|---|---|---|
| [v1](../results/v1.json) | The agent at the end of milestone 3 | 39 of 40 | 15 of 15 | $0.84 | `api-errors`: it could not see the rejected API requests |
| [v2](../results/v2.json) | v1 with the tool `list_api_requests` | 40 of 40 | 15 of 15 | $0.85 | None |

The [dashboard](architecture.md#the-dashboard) shows both runs side by side. Its page **Test chats** opens every chat with
its checks in plain words and the reason why it failed.

Both ran on 28 December 2026. Claude also read all chats of both runs and found no score to be unfair.
v2 has a full score, so these 40 conversations can still show a step back, but no further progress. That needs
harder ones.

## Held-out conversations

15 of the 40 are held out and reported separately. Do not change the prompt, the tools or the checks because of them. If
the other 25 get better and these do not, the agent was fitted to the test.

They are not unseen:

- Claude wrote them together with the others, and read all 40 chats after each run to see if the scores were fair.
- The page with the test chats shows them too, so that anyone can check the score. The report in the terminal still
  names a held-out conversation that failed, but not why.

What can be said is that the one change since v1, the tool `list_api_requests`, came from `api-errors`, which is not held out.
Conversations that the author of the agent did not write would be a stronger test.

## What the score cannot tell

- Code looks for facts and forbidden words. It cannot judge tone, and it can miss a mistake that nobody
  thought of. Read the saved chats before quoting a number.
- 40 conversations are few. One more mistake changes the result by 2.5 points, and the same agent can
  score differently in the next run.
- All customers are invented, so real customers will ask things that are not covered.
