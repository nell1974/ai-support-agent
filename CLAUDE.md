# AI Support Agent

A technical support agent for a fictional SaaS company. It investigates problems
with tools, acts only after the customer confirms, and escalates when evidence is
missing. The main goal is measured performance, not the number of features.

## Commands
- `npm run check`: type check and tests. It must pass before every commit.
- `npm test`: tests only.
- `npm run test:live`: agent tests with the real model. Needs a key and costs money, so
  run it only when the agent's prompt, tools or model change.
- `npm run evaluate -- --budget <dollars>`: score the test conversations with the real model.
  Costs money, so ask before a full run. See `docs/evaluation.md`.
- `npm run chat -- <email>`: chat with the agent as a demo customer.
- `npm run seed`: create `data/parcelwren.db` with the demo data (see `docs/company.md`).

## Project notes
Read `docs/home.md` first for the overall picture, then only the notes the task needs.
Notes can be out of date, so check the code before changing anything. Update every
affected note in the same pull request.

## Workflow
- Never commit to `main`. Use one short-lived branch and one pull request per change.
- Aim for under 300 changed lines of logic per pull request, tests included with the code.
- Claude may merge a pull request after reviewing the diff, and once `npm run check`
  and CI pass.
- `features.json` is the source of truth for progress. Set `passes` to true only
  when the test named in `test` proves the feature. Do not remove or reword a
  feature to make it pass.
- If a change edits, skips or removes an existing test, say so in the pull request.

## Explain the work
After each milestone, explain what was built, why it was built that way, what can
break, and which questions an interviewer might ask about it.

## Rules
- All companies, customers and data are fictional. Never use real customer data.
- Secrets live in `.env`, which is never committed.
- Node runs the TypeScript files directly, so imports need the `.ts` extension.
- Prefer Node's built-in modules. Explain every new dependency in the pull request.
- Work in one main agent. Use subagents only for bulky reading and a final review.
