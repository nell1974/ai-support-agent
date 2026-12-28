# Project notes

Start here. These notes give the overall picture of the AI Support Agent. To read
them in Obsidian, choose **Open folder as vault** and pick the `docs` folder.

| Note | Answers |
|---|---|
| [Architecture](architecture.md) | What are the parts, and how do they fit together? |
| [Database](database.md) | What is stored, and how are the tables related? |
| [API](api.md) | How does the API behave, and what can go wrong? |
| [Knowledge base](knowledge-base.md) | Where do I look for a symptom, and what do the terms mean? |
| [Decisions](decisions.md) | Why was it built this way? |
| [Company and scenarios](company.md) | Who are the fictional customers, and what is wrong? |
| [Evaluation](evaluation.md) | How is the success rate measured, and what does a run cost? |
| [Safety conversations](safety-conversations.md) | How should the agent react to tricks, abuse and a customer in crisis? |

Progress is not repeated here. `features.json` is the source of truth for it.

## Keeping the notes useful

- The code wins. If a note and the code disagree, fix the note.
- A pull request that changes something described here updates the note too.
- Notes explain structure and reasons. They do not copy code or list every test.
- Links are normal Markdown links, so they work in Obsidian and on GitHub.
