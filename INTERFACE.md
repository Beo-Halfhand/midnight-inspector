# Interface, for whoever writes the tests

Read DESIGN.md first; it says what must happen. This page only says how to call it.

**Inspector** (`managed/inspector-keys`, constructor: one `terms` object)
`terms = { rules, judge, disputer, reviewer: Uint8Array(32); answerBy, disputeBy, reviewBy: bigint seconds }`. The three keys are `pureCircuits.roleId(secret)`.
The id to ask for, and what an answer is about: `pureCircuits.aboutOf(terms)`.
Witness: `secret`, 32 bytes, the caller's secret.

| Circuit | Who | Refusals |
|---|---|---|
| constructor | | `judge, disputer and reviewer must be three keys` · `answerBy must be set` · `disputeBy must be at least an hour after answerBy` · `reviewBy must be at least an hour after disputeBy` |
| `decide(answer, evidenceCode)` | judge | `only the judge` · `there is already an answer` · `too late to answer` · `an answer is met or notMet` |
| `dispute()` | disputer | `only the disputer` · `there is no answer to dispute` · `too late to dispute` |
| `review(answer)` | reviewer | `only the reviewer` · `there is no dispute to review` · `too late to review` · `an answer is met or notMet` |
| `outcome(id)` | anybody | returns `{ about, answer, who, final, endsBy }`; for an id it doesn't know, all zero. `endsBy` is `reviewBy`. Before the answer is final it shows what was said so far with `final: false`. `who` is always zero. On a planted state that makes no sense it refuses: `the stage and the answer on the ledger don't agree`, or the constructor's messages |

`Answer` as numbers: none 0, met 1, notMet 2, unproven 3. Public fields: `terms`, `stage` (waiting 0, answered 1, disputed 2, reviewed 3), `said`, `evidence`.

**Payout** (`managed/payout-keys`, constructor: `judge {bytes}, caseId, about, amount, beneficiary {bytes}, sponsor {bytes}, backstopAt`). No witnesses.

| Circuit | Who | Refusals |
|---|---|---|
| constructor | | `the amount must be above zero` · `the pot must say what the answer is about` · `must be two addresses` · `an address is empty` |
| `fund()` | anybody | the constructor's four once more · `this pot has had its money` · `the answer is about another question` · `there is already an answer, or the time to answer is over` · `the time to answer is over` (only for a judge other than Inspector) · `backstopAt must be at least 7 days after` · `more than 400 days away` |
| `release()` | anybody | `the answer is about another question` · `the answer is not final` · `the answer is not met` · `the answer names a winner` (never from Inspector) · `there is no money in this pot` |
| `refund()` | anybody | `the answer is about another question` · `the answer is not final` · `the answer is not against paying` · `there is no money in this pot` |
| `backstop()` | anybody | `backstopAt has not come yet` · `there is no money in this pot` |

`State`: waiting 0, funded 1, paid 2, refunded 3. Public fields: `state`, `amount`, `about`, `caseId`, `beneficiary`, `sponsor`, `backstopAt`, `judge`.

Time is the block's time in seconds. "Before X" means strictly before; "from X on" includes X itself.
