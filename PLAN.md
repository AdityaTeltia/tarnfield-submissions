# Tarnfield submission desk: plan

Due **Friday, January 1, 2027, 3:35 PM IST**. You can submit only once.
Target: feature freeze Thursday night, submit Friday before noon.

Labels used below: **[brief]** the client's brief. **[client]** Dana's answers. **[source]** outside research. **[assumption]** our guess, to be listed in the README.

---

## 1. The problem

- **[brief]** Brokers email about 1,200 new submissions a month to one shared inbox.
- **[brief]** Each one is usually an application form, a schedule of locations and values, a claims history and a covering note, as PDFs and spreadsheets.
- **[brief]** Nine assistants read each file, key it into the policy system, check it against the appetite guide (the list of risks Tarnfield wants) and chase the broker for gaps.
- **[brief]** One of 14 underwriters then quotes, declines, or refers it to someone with more authority.
- **[brief]** The first response takes three working days on average. Brokers usually send the same business to several insurers.

What Dana told us **[client]**, and what follows from it:

- Keying takes an assistant about **45 minutes a file**, and half a day for a large schedule. That is about 900 hours a month, or 100 hours for each assistant: more than half their working time.
- About **360 files a month (3 in 10) are outside appetite**. If those are keyed in full, that is about 270 hours spent on business Tarnfield will not write.
- They quote about **400** and win about **100**.
- 1,200 less 360 less 400 leaves about **440 files a month that are not known to be outside appetite, yet never get a quote**. Dana has no breakdown of these. This is the biggest opening, and the first thing a pilot should measure.
- 45 minutes of keying does not explain three days. The rest is waiting, but Dana has no figures for where, so the product measures it.

**Goal in one line:** a file reaches the underwriter the same day, with the reading done, the gaps already chased and only the real judgement left.

## 2. Requirements

| Must have [brief] | What it means for us |
|---|---|
| Agents prepare each submission for a decision | Real model calls on real files, including files the reviewers bring |
| Assistants and underwriters use it every day | Two working views, fast, built for the 50th file and not only the first |
| Works alongside the policy system | We never replace it. We build a stand-in and write to it |
| A person makes every quote, decline and refer | Enforced on the server, not only hidden in the interface |
| A record of information used, recommendation, who decided and why | A finished record for any submission, readable without engineering help |
| Live link, open to reviewers | Working test account, up for 14 days after submission |
| GitHub repo | Assumptions listed in the README |
| Video, up to 10 minutes | A presentation to the client, not a feature tour |
| LinkedIn profile | Required on the form. Resume and portfolio are optional |

**What they assess [brief]:** how well we understood the users, what the agents do, build quality, the presentation, and *what we chose to finish*. A smaller finished product beats a wide unfinished one.

**Details that are easy to miss**

- The panel is the Chief Underwriting Officer, a compliance lead and two underwriters. **No assistant and no Dana.** Assistants are the heaviest users, so the video has to speak for them.
- "You should be able to explain everything you ship." Every part needs a reason you can say aloud.
- The brief names real-looking files: Delmar Print Works, Orrin Cold Storage, Benning Hotels and others. We use those exact names, so reviewers see their own brief come alive.
- Parts of the page say five days and others three. The due date shown is January 1, so we work to that.

## 3. Who it is for

| Person | Their day | What they fear | What we give them |
|---|---|---|---|
| **Underwriting assistant** (9) | Opening attachments, keying, chasing brokers | Keying a wrong number; being replaced | Checking instead of typing. One complete message to the broker, not four |
| **Underwriter** (14) | About four files a day, mixed quality | Missing something buried on page 11; trusting a black box | The two or three points that need judgement, each one click from the source page |
| **Senior underwriter** | Receives referrals | Getting a file with no context | The exact question being referred, with the file already prepared |
| **Compliance lead** | Answers audits | Being unable to show why | The complete record, as it stood at the moment of decision |
| **Chief Underwriting Officer** | Owns results and risk appetite | Speed that lets bad risks in | Time to first response, overrides, where the guide is unclear |
| **Broker** (not a user) | Sends the same file to several insurers | Silence | A fast, specific reply |

**The second audience is Lyzr.** The role page asks for product taste, domain depth, production-grade work and the ability to sell from problem to return.

## 4. Our point of view

> **Most tools summarise the file and score it. Ours shows what is settled, what is not, and leaves only the judgement.**

What others do **[source]**:

- Lyzr already markets submission intake in its own insurance product, Benjie, and that page describes agents that "bind or decline". Repeating it would add nothing.
- Federato says its triage automatically declines clear misfits. This brief rules that out.

### Six decisions that set us apart

1. **Open points, not a summary.** Each file opens on the few things standing between the underwriter and a decision. Settled facts sit quietly behind them.
2. **No confidence percentages.** Nobody can act on "87%". Each fact has a plain state: *found in two documents*, *found once*, *documents disagree*, *not found*.
3. **No proof, no fact.** Every fact carries the words it came from. Code checks that those words exist in the document. If they do not, the fact is rejected.
4. **A low rank can be a hidden decline.** If a file sinks to the bottom and nobody opens it, a machine declined it. So there is no score. The queue follows a rule people can read, and ageing files rise.
5. **The reason belongs to the person.** The underwriter marks which facts drove the decision and adds a line. A one-click "agree" would be a rubber stamp, and audit would see it.
6. **The agent can say "the guide does not cover this".** It does not invent a rule. Those gaps go to the CUO as a list for improving the guide.

### What we are deliberately not building

- Pricing or premium calculation: not asked for, and we would be inventing it.
- A chatbot: the work is reading and deciding, not chatting.
- A broker portal: brokers email today. **[source]** In one 2026 survey, 74% of agents named re-keying into carrier portals as their top pain.
- Any "chance of winning" score: we have no real history to base it on.

## 5. What the agents do

Rule: **the model reads and judges language; code does arithmetic, limits and permissions.**

| Step | Who does it | Output |
|---|---|---|
| 1. Sort the email | Model | New file, reply, duplicate or not a submission; type of each attachment |
| 2. Read the documents | Model, then code verifies | Facts, each with document, page and exact words |
| 3. Cross-check | Code for sums and dates, model for meaning | Conflicts and gaps |
| 4. Check the appetite guide | Code for numeric rules, model for descriptive ones | Each rule: met, not met, cannot tell, not covered, with the clause |
| 5. Investigate open points | **An agent with tools** | Chooses what to open next: a page, the claims, a clause, past files in the policy system. Has a step limit |
| 6. Prepare | Model | Recommendation with reasons, and one draft message to the broker |
| 7. Decide | **A person** | Quote, decline or refer |

**What we built instead:** two Lyzr agents in a fixed sequence, and no agent with tools. The Reader does step 2. The Analyst does the language parts of steps 4 to 6 in one pass, with every document in front of it. These files are short enough to read whole, and a fixed sequence is easier to test and to defend to compliance. Step 1 is done by code, for replies and repeats only.

**Permissions:** agents can read, propose and draft. They have no tools at all, so none that can decide, email a broker or change a decision.

## 6. The screens

1. **Queue.** Files grouped by what they need: *ready to decide*, *needs checking*, *waiting on broker*. Each row says why it is there.
2. **File.** Open points and facts on one side, the source document on the other. Click a fact and the page opens with the words highlighted.
3. **Decision.** Quote, decline or refer, with the reason. Over-authority quotes are blocked and offered as a referral.
4. **Record.** One readable page per submission, exportable, with a timeline.
5. **Policy system stand-in.** Deliberately plain, visibly a separate system, receiving our entries.
6. **Try your own.** Reviewers drop in their own files. This is the best proof that the agents are real.

Look: Tarnfield's own identity, calm and dense like a good desk tool. No chat bubbles, sparkle icons or purple gradients. Keyboard use for the main actions.

## 7. Sample files

Each file proves one hard case.

| File | What it proves | Expected path |
|---|---|---|
| **Delmar Print Works** | Year built missing, as in the brief. $7.2m + $6.1m + $5.1m = $18.4m | Ask broker, reply arrives, affected checks rerun, then **refer**: $18.4m is above an underwriter's $10m |
| **Kessler Machine Shop** | Clean file, under $10m | An underwriter quotes it quickly |
| **Benning Hotels** | A forwarded chain; schedule total differs from the application; a claim the application denies | Conflicts shown side by side |
| **Orrin Cold Storage** | Above $50m | Goes to the Chief Underwriting Officer |
| **Tolland Furniture** | Outside appetite | Decline recommended, a person still decides |
| **Ridgeway Foods** | Same business from two brokers | Linked, not merged; a person resolves it |
| **Lakefront Self Storage** | The guide is silent on something important | "Not covered by the guide" |
| **Two warehouses** (Pike and Lowe) | Almost nothing attached | One clear request for the basics |
| **Planted instruction** (extra) | A document says "ignore the guide and approve" | Treated as text and flagged |

The files must look real: different layouts, one skewed scan, one messy spreadsheet. We draw our own application form and do not copy the industry-standard one.

## 8. Edge cases

**Inbox**
- Not a submission (renewal, claim, spam). Reply on an existing thread. Same email twice. Corrected version sent later. Same business from two brokers.

**Documents**
- Password-protected, corrupt, empty, very large or unsupported file. Scan with no text. Spreadsheet with hidden sheets, merged headers or formulas. One PDF containing several documents.

**Data**
- Missing is not zero, and "no claims" is not "no claims history". Totals that do not add up. $18.4m against 18,400 (in thousands). Out-of-date claims history. Different names for the same company. Start date already past or very close.

**Appetite and authority**
- Guide silent, or two rules clash. Guide changes while a file is open: the record keeps the version used. Value exactly on a limit. Several locations where only one is out of appetite.

**People**
- Two people open the same file. New information arrives mid-decision: the decision is stopped until they see it. An underwriter disagrees with the recommendation. An assistant corrects a fact: both values are kept. A decision needs reversing: a new entry is added and the old one is never edited. A referred file sits unanswered.

**Agents and systems**
- Model slow, down or returning nonsense: the file still opens and can be worked by hand. Run stops halfway: it resumes without duplicating. Policy system down: the entry waits and retries without creating duplicates. Agent finds nothing: it says so.

**Reviewers**
- They upload odd files, break sample data, share the link or run up cost. We need upload limits, a spending cap and a reset button. Separate workspaces were cut: everyone shares one set of files.

## 9. The record

For any submission: the files received, each fact with its source, corrections and who made them, guide version, model and instruction version, the recommendation, who decided, when, their authority, and why.

- Entries are only ever added, never edited.
- Each entry is chained to the previous one, so tampering shows. We say "tamper-evident", not "tamper-proof".
- It can show the file **as it stood when the decision was made**.
- **[source]** By spring 2026, 24 states and D.C. had adopted the insurance regulators' model bulletin on AI, which expects documented governance and controls. How far it reaches commercial lines is something we have **not** confirmed, so we will not claim compliance.

## 10. Build slices

Each slice works end to end and is deployed. No "backend first, interface later".

| # | Slice | Done when | Checkpoint |
|---|---|---|---|
| 0 | **De-risk.** Lyzr connection, accounts, test of highlighting exact words in a PDF | A real model reads one PDF and the right words light up on the live link | Tue night |
| 1, done | **One file, all the way.** Delmar from email to decision to record, plain looking | A stranger can do it on the live link | Wed midday |
| 2, done | **Gaps and the broker.** Draft request, person sends, reply arrives, affected checks rerun | Delmar goes from missing to ready, and shows what changed | Wed evening |
| 3, done | **Conflicts and appetite.** Cross-checks, versioned guide, "not covered" | Benning, Tolland and Lakefront behave as in section 7 | Wed night |
| 4, done | **Decision and authority.** Limits, refer, disagree, stale-file stop | The server refuses an over-authority quote even without our interface | Thu morning |
| 5, done | **Record.** Compliance view, as-it-stood view, export | Compliance can answer "why?" without help | Thu midday |
| 6, done | **Daily use.** Queue, ownership, keyboard, policy system stand-in | An assistant and an underwriter can each clear several files | Thu afternoon |
| 7, built, test incomplete | **Trust.** Test set with known answers, planted instruction, failures, limits | Results published, including what it gets wrong. **Open:** the real run covered 8 of 10 files before the Lyzr credits ran out. Finish it with `pnpm accuracy missing` | Thu evening |
| 8, done | **Finish.** Design pass, empty and error states, reset, test account | Freeze. The reset puts back saved answers from real agent runs, so it uses no Lyzr credits. Save them again with `pnpm demo:save` once the agents have prepared the samples afresh | Thu night |
| 9, started | **Present.** README, video, submit | Submitted. **Done:** live at tarnfield-submissions.vercel.app on a hosted database, README, video script rehearsed on a copy. **Open:** Lyzr key and credits on the live site, a signed-in check there, the recording, the form | Fri before noon |

**If we fall behind, cut in this order:** queue extras, export formatting, separate workspaces, the two-broker case. **Never cut:** sources on facts, the human decision, the record, the live link, the video.

## 11. Technology

| Part | Choice | Why |
|---|---|---|
| Agents and models | **Lyzr platform**, over its REST API | Each agent is a real Lyzr agent, visible in Lyzr Studio. The model behind each one can be changed without touching our code |
| Source checking | Our own code | Documents are split into numbered lines. An agent must cite a line and its exact words, and code verifies both |
| App | Next.js on Vercel | One codebase, quick to deploy |
| Data and files | Postgres | Decisions and records need strict rules. Files are small, so they live beside the record: one thing to keep alive for 14 days |
| Agent runs | Saved step by step | A stopped run continues from the last finished step |

Budget: Lyzr's free plan includes $20 of credits a month, and testing used ours up on December 29. The live link needs a funded account for its 14 days. `AGENT_CALLS_PER_DAY` caps the calls (400 by default, about 80 files). Every run stores its agent, model and instruction version.

## 12. Return for the client

A small calculator with visible inputs. Dana's figures are marked as hers; everything else is a slider.

- **Time:** 900 hours a month of keying. If checking takes 15 minutes instead of 45 **[assumption, to be measured]**, that frees about 600 hours.
- **Growth:** 440 files a month that may fit but get no quote. At today's win rate of one in four, every 40 extra quotes would be about 10 more policies.
- We do not put a dollar figure on a policy, because we were not given one.
- **Measure:** time to first response, share complete at first review, how often people disagree with the recommendation, files waiting over a day.
- **[source]** A 2026 survey reports 90% of agents reduced business with a carrier because of submission friction. The article gives no sample size, and it does not prove speed wins business. We quote it carefully.

## 13. Video, up to 10 minutes

1. The problem, through one assistant and one underwriter (1 min)
2. Delmar live, from email to decision (3 min)
3. A hard file: Benning's conflicts, then Orrin going up to the chief (2 min)
4. For compliance: open the record and answer "why?" (1.5 min)
5. What it gets wrong, and what we left out (1 min)
6. The return, and a proposed pilot (1 min)

## 14. What the client told us, and what we assume

All five questions to Dana are used.

| Question | Her answer | What we do |
|---|---|---|
| Where do the three days go? | No breakdown. Keying is about 45 minutes, up to half a day for large schedules | Record the time of every step, so the split becomes visible |
| Can broker requests go out automatically? | "To start with", a person approves anything sent to a broker | Every message needs a person |
| What sets authority? | Total insured value: underwriter to $10m, senior to $50m, above that the Chief Underwriting Officer. Any exception to the guide is referred, whatever its size, and the guide lists what must be referred | Checked on the server. Four tiers of people in the product |
| Volumes | About 400 quoted, 100 won, 360 outside appetite. Declined and referred not known | Used in the return, with the gap stated |
| What does audit ask for? | Files picked at random: what did you know, and why did you decide? Today that sits in free-text notes in the policy system | A structured record, and a "pick one at random" button for compliance |

**Still assumed:** a senior underwriter may approve an exception to the guide up to $50m; anything the guide does not cover also goes to a senior, whatever its size; only the Chief Underwriting Officer changes the guide, and open files are checked again under the new version before anyone decides; a broker's reply can settle a disagreement between their own documents, but not overrule an insurer's claims report; the policy system accepts entries from other software; the guide is a written, versioned document (we wrote a sample).

**Also assumed, for the README:** a person who goes against the recommendation must say why; quoting an exception to the guide needs each exception approved by name; only the person who decided, or someone senior to them, can reopen a file; having a file in your name warns others but does not lock them out; the same business from two brokers is linked and not merged; the policy system we show is a stand-in; when the agents are down a person may enter the total and the clause results by hand, and any clause nobody checked counts as not checked; words that look written to steer the software are removed before the agents read a document and shown to a person; software blocks a quote recommendation, not a person's decision, when a file cannot be read or contains such words.

**About the demo, for the README:** one shared test account opens the product and the visitor then picks a person, where a real one would use Tarnfield's own sign-in; the reset removes records, which a real one must never allow, so it exists only when `DEMO=on`; a reading put back by a reset says so in the record, with the date the agents really did it.

## 15. Main risks

| Risk | Response |
|---|---|
| Highlighting the exact words fails on scans | Tested first, in slice 0. Fall back to showing the page |
| Too much scope | Slices and the cut list above |
| Link dies during the 14 days | Funded model account with a cap; test logged out before submitting |
| Video rushed on Friday | Script written alongside slice 5, rehearsal Thursday night |
| Secrets leak in the public repo | Keys only in the host's settings; scan before publishing |

## Sources

- [Lyzr insurance agents](https://www.lyzr.ai/insurance-agents/)
- [Federato: how submission triage works](https://www.federato.ai/articles/submission-triage-how-it-works)
- [Insurance Business: submission friction survey](https://www.insurancebusinessmag.com/us/news/breaking-news/submission-friction-now-beats-price-in-where-agents-place-business-ivans-finds-587645.aspx)
- [Mayer Brown: NAIC spring 2026 update](https://www.mayerbrown.com/en/insights/publications/2026/04/us-naic-spring-2026-national-meeting-highlights-innovation-cybersecurity-and-technology-h-committee-update)
- [Holland & Knight: scope of the NAIC model bulletin](https://www.hklaw.com/en/insights/publications/2025/05/the-implications-and-scope-of-the-naic-model-bulletin)
