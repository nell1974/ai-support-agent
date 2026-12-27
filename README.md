# AI Support Agent

An AI technical support agent for a fictional SaaS company. It investigates
customer problems with tools, asks before it changes anything, and hands over to a
human when the evidence is not good enough.

**Status:** early development. [features.json](features.json) lists every planned
feature and whether a test proves it works yet.

## Run the checks

Requires Node.js 24 or newer.

```sh
npm install
npm run check
```

## How it is built

The project is developed with Claude Code. Every change goes through a pull request
that must pass automated checks before the repository owner merges it.

All companies, customers and data in this project are fictional.
