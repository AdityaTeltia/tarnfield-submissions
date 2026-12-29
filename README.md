# Tarnfield Submissions

Agents read what brokers send, check it against the documents and the appetite guide, and prepare each file. A person makes every decision.

Built for the Lyzr reimagination challenge. The plan, assumptions and client answers are in [PLAN.md](PLAN.md).

## Run it

Needs Node 22 or later, pnpm and Postgres.

1. Copy `.env.example` to `.env.local` and fill in the database address, a session secret and a Lyzr API key.
2. `pnpm install`, then `pnpm db:setup`, `pnpm seed` and `pnpm lyzr:setup`.
3. `pnpm dev`, then open http://localhost:3100.

`pnpm test` uses a separate database and a stand-in for Lyzr, so it costs nothing. `LYZR_MODEL` picks the model. We develop on `openai/gpt-5-mini`.
