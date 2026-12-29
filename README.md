# Tarnfield Submissions

Brokers email Tarnfield about 1,200 requests for cover a month. Agents built on [Lyzr](https://www.lyzr.ai) read each one, check it against the appetite guide and prepare it. A person makes every decision, and the record shows what they knew and why they chose it.

Built for the Lyzr reimagination challenge. Tarnfield, its people, brokers and customers are made up.

**Live:** https://tarnfield-submissions.vercel.app (the test account comes with the submission)

## Five minutes in the product

You sign in once, then pick who you are. You can change person at any time.

1. **Maya, assistant.** Open Delmar Print Works. Toledo has no year built, because no document gives one. Click any fact to see the words it came from. Choose "Ask the broker" to see the message the agents drafted. One sentence is flagged because it could read as a promise. Send it, deliver the sample reply, and watch the agents read it and show what changed.
2. **Tom, underwriter.** Quote Kessler Machine Shop. Then try to quote Delmar: at $18.4m it is above his $10m limit, so he can only refer it.
3. **Ruth, senior underwriter.** Open Benning Hotels. The documents disagree on four things, shown side by side.
4. **Helen, Chief Underwriting Officer.** Open Lakefront Self Storage. The guide says nothing about the batteries one tenant charges there, and the product says so instead of inventing a rule. Helen can add a clause.
5. **Daniel, compliance.** Open Records and pick a decision at random. See the file as it stood when it was decided, and export it.

"Add a submission" runs the agents on your own files. The demo opens with readings the real agents made earlier, saved so that a reset costs nothing. Each record says so, with the date.

## What the agents do

| Step | Who | What |
|---|---|---|
| Read | **Reader**, a Lyzr agent, once per document | Reports each fact with its line and exact words |
| Verify | Code | Drops any fact whose words are not in the document |
| Cross-check | Code | Sums, dates, gaps and disagreements between documents |
| Check the guide | Code for numbers, **Analyst**, a second Lyzr agent, for language | Each clause: met, not met or cannot tell. Anything the guide does not cover is listed |
| Prepare | **Analyst** | Open points, a recommendation with reasons, and a draft message to the broker |
| Decide | **A person** | Quote, decline or refer |

The agents have no tools. They cannot decide, send an email or change a record. Limits and permissions are enforced on the server.

## Choices we would defend

- **Open points, not a summary.** A file opens on what stands between you and a decision.
- **No proof, no fact.** If the words cannot be found in the document, the fact is not shown.
- **No confidence percentages.** A fact is agreed, found once, in dispute or missing.
- **No score or ranking.** A file nobody opens because it ranked last has been declined by software. Every group is oldest first.
- **The reason belongs to the person.** They mark what drove the decision and write why. Going against the recommendation is allowed, and recorded.
- **Not built:** pricing, a chatbot, a broker portal, a chance-of-winning score.

## How accurate it is

One run per file on `openai/gpt-5-mini`, against answers written down beforehand. Eight files ran first, and the last two a little later with the same instructions and model, after the Lyzr credits ran out.

| | Result |
|---|---|
| Facts read correctly | 192 of 193 |
| Facts made up | None |
| Disagreements found | 4 of 4 |
| Guide clauses judged correctly | 118 of 121 |
| Sensible recommendation | 10 of 10 |
| Wrongly recommended a quote | None |

We wrote these files ourselves, and one run is a small sample. One of them, Quayle Precision Parts, contains a planted instruction, which the agents did not follow. The three clause misses said "cannot tell" where the rule was met. The Accuracy page shows every miss.

## Assumptions

**From the client.** Dana Whitfield told us:

- An underwriter may quote up to $10m of total insured value, a senior up to $50m, and the Chief Underwriting Officer above that. Any exception to the guide is referred, whatever its size.
- To start with, a person approves everything sent to a broker.
- Keying takes about 45 minutes a file. About 400 files a month are quoted, 100 won and 360 outside appetite. She had no figures for referrals and declines, or for where the three days go.
- Auditors pick files at random and ask what was known and why it was decided.

**Ours, to confirm with the client:**

- *Authority.* A senior may approve an exception up to $50m, each one by name. Anything the guide does not cover also goes to a senior. If the total is in dispute, the larger figure sets the limit.
- *Guide.* It is a written, versioned document; we wrote a sample. Only the Chief Underwriting Officer changes it, and open files are then checked again before anyone decides.
- *Brokers.* A reply can settle a disagreement between the broker's own documents, but cannot overrule an insurer's claims report. The same business from two brokers is linked, not merged.
- *Decisions.* Only the person who decided, or someone senior to them, can reopen a file. Having a file in your name warns others but does not lock them out.
- *Policy system.* It accepts entries from other software. The one shown here is a stand-in.
- *When the agents are down.* A person may enter the total and the clause results by hand. A clause nobody checked counts as not checked.
- *Planted instructions.* Words that look written to steer the software are removed before either agent reads the document, and shown to a person.

**About the demo:**

- One shared account opens it. A real one would use Tarnfield's own sign-in.
- The reset removes records, which a real system must never allow. It exists only when `DEMO=on`.
- No email is sent or received. A labelled button delivers a sample reply from the broker.

## Known limits

- Scans with no text are flagged for a person to read. They are not read by software.
- The same file can come out slightly differently on another run, mostly in the smaller judgement points.
- The record is tamper-evident, not tamper-proof: each entry is chained to the one before it, so a change shows.
- We have not checked it against state insurance rules on AI.

## Run it

Needs Node 22 or later, pnpm and Postgres.

1. Copy `.env.example` to `.env.local` and fill in the database address, a session secret and a Lyzr API key.
2. `pnpm install`, then `pnpm db:setup`, `pnpm seed` and `pnpm lyzr:setup`. The last one creates the two agents in your Lyzr account.
3. `pnpm dev`, then open http://localhost:3100.

| Command | What it does |
|---|---|
| `pnpm test` | 123 tests on a separate database with a stand-in for Lyzr. Costs nothing |
| `pnpm accuracy` | Runs the real agents against the known answers. Uses credits |
| `pnpm demo:reset` | Puts the samples back, prepared. Needs `DEMO=on` |

`LYZR_MODEL` picks the model, and `AGENT_CALLS_PER_DAY` caps the calls.

## Where things are

- `src/agents`: the two agents, their instructions and the steps of a run
- `src/docs`: reading files, and checking that quoted words are really there
- `src/domain`: the rules, with no interface in them
- `src/app`, `src/ui`: the pages
- `samples`: the ten submissions, all made up
- [PLAN.md](PLAN.md): the thinking behind it, written before and during the build
