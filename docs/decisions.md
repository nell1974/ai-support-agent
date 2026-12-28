# Decisions

Back to [Project notes](home.md). Each row records a choice and its cost. Add a row
when a pull request makes a choice that someone would later question.

| Decision | Why | Cost |
|---|---|---|
| SQLite through `node:sqlite` | No server to install and no dependency to add | One file on one computer, which is enough for a demo |
| Node runs TypeScript directly | No build step | Needs Node 24 or newer, and `.ts` in imports |
| Node's own HTTP server, no framework | The API is small, and there is less to maintain | Routing and checks are our own code |
| `account_id` on every customer-owned table | Every query can be limited to one customer | The value is repeated in each table |
| Strict tables with allowed values | The database rejects wrong data | A new value means changing the schema and seeding again |
| Bad parameters give an error | A mistake in a filter cannot look like a real answer | Callers must be exact |
| The API is read-only | Nothing can change before customer confirmation exists | Actions such as a retry come later |
| The API listens on `127.0.0.1` only | It has no sign-in, and the caller chooses the account | It cannot be used from another computer |
| Demo times are relative to seeding | A problem from "two hours ago" stays believable | Seed again when the data gets old. Tests use a fixed date |
| A feature passes only with a test | Progress stays honest | The check finds a missing test file, not a weak test |
| The official Anthropic SDK is the first runtime dependency | It handles sign-in, retries and types for the model API | One package to keep up to date |
| Agent tools call the API's router directly | The agent and the API share the same checks | The agent must run on the same computer as the database |
| Our own agent loop on the Messages API | Confirmation and account limits sit in code we can test | We maintain the loop |
| Claude Opus 5.6 at medium effort | A strong starting point to measure cheaper setups against | Costs more than smaller models, and Anthropic keeps requests for 30 days |
| No automatic switch to another model after a refusal | Results must belong to one known model | The customer sees an error and can rephrase |
| Normal tests use a scripted model | They are free, fast and the same every time | They prove the code's limits, not the model's reasoning. `npm run test:live` checks that |
| Spending limits in our own code and SQLite | No Redis or gateway to run, and tests can prove them | They hold for one database only. Several servers would need a shared one |
| The most a message may cost is reserved before it starts | Chats at the same time cannot overshoot a limit together | A user is paused with up to $0.25 left |
| No automatic retry of a failed model call | A repeated call could be billed twice unseen | A short outage shows an error, and the customer sends the message again |
| The customer confirms a ticket before it opens | The agent changes nothing on its own | A customer who closes the page first has no ticket |
| In a crisis, the handover needs no confirmation | Waiting for a button press could cost a life | The AI can be wrong, and then a person reads a chat for nothing |
| The support team is a terminal command | It proves the handover without building a second app | Nobody is notified. A real product would connect a ticket system |
| A flag never blocks anyone | The agent can be wrong, and an angry customer often has a real problem | An abusive customer can carry on until a person or a limit stops them |
| The side panel of the demo page shows a flag | People who watch the demo see what happens | A real page must hide it from the customer |
| Code holds the translations of action texts | The customer must understand exactly what they confirm | A new language needs new sentences in code |
| Chats are saved in full | A person can take over without asking everything again | Chats can hold personal data. A real product needs a deletion rule |
| One retry per export, enforced in code | A longer timeout that failed once is not the real fix | A person must handle rare cases where a second retry would help |
| The chat page is plain HTML and JavaScript | One small page needs no framework, build step or dependency | A larger interface would need more structure |
| The page answers in one piece, without streaming | The server stays simple | The customer waits several seconds and sees only "checking" |
| Chats on the page live in memory | No new tables to protect | A restart ends every chat |
| The agent picks a help article from a list of titles, without a search index | Five articles fit in the tool description, and nothing can be missed by a search | With many articles, the list gets long and a search is needed |
| Code adds a missing article title to the answer | A source never depends on the model remembering it | A title can appear although the article did not help |
| The rules in the prompt come before anything about the customer | Chats share them in the cache, which makes each new chat cheaper | Text about one customer must stay in the last part, or the saving is lost |
| Code scores the test conversations, not another AI | The same chat always gets the same score, for free | Checks look for words, so they can miss a mistake or reject a good answer. A person reads the chats |
| 15 of 40 test conversations are held out | They show if the agent improved or was only fitted to the test | Fewer conversations to learn from |
| Held-out chats can be opened like all others | Anyone can check whether the score is fair | They are no longer unseen, so later versions need new ones |
| An evaluation needs a budget on the command line | Nobody starts a paid run by accident | One more thing to type |
| The dashboard reads saved runs and never starts one | Opening the page is free, and the numbers stay the same | A new run must be saved in `results/` and named in code |
| The dashboard keeps test results and saved chats apart | A test must not look like a real customer | Two sections instead of one total |
| Notes live in the repository | They are reviewed together with the code | They must be updated in the same pull request |
