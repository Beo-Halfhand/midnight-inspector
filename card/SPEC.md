# SPEC — Inspector 0.1 with one pot

## Purpose

A pot pays one of two fixed addresses once a judge's answer is final. The answer, the amount and the addresses are public on purpose.

## Roles

| Role | Recognised by | Can |
|---|---|---|
| Judge | `roleId(secret)` equals `terms.judge` | answer once before `answerBy` |
| Disputer | `roleId(secret)` equals `terms.disputer` | object once before `disputeBy` |
| Reviewer | `roleId(secret)` equals `terms.reviewer` | decide a dispute once before `reviewBy` |
| Anyone | no check | fund, release, refund, backstop, read the answer |

## Public ledger fields

| Field | Type | Written by | Why public |
|---|---|---|---|
| `terms` | `Terms`, sealed | constructor | everybody must know the rules, keys and dates before money goes in |
| `stage` | `Stage` | `decide`, `dispute`, `review` | which step comes next |
| `said` | `Answer` | `decide`, `review` | the answer |
| `evidence` | `Bytes<32>` | `decide` | a hash of what the judge looked at |
| `judge` | `Judge`, sealed | constructor | which contract is asked |
| `caseId`, `about` | `Bytes<32>`, sealed | constructor | which question |
| `amount` | `Uint<64>`, sealed | constructor | the exact amount |
| `beneficiary`, `sponsor` | `UserAddress`, sealed | constructor | the only two places the money can go |
| `backstopAt` | `Uint<64>`, sealed | constructor | when the money goes back without an answer |
| `state` | `State` | `fund`, `release`, `refund`, `backstop` | in and out, once each |

## Private state

Each of the three roles keeps one 32-byte secret, made fresh for this case.

## Circuits

| Circuit | Caller | Args | Effect | Asserts |
|---|---|---|---|---|
| `decide` | judge | `answer: Answer, evidenceCode: Bytes<32>` | writes the answer | `only the judge`; `there is already an answer`; `too late to answer`; `an answer is met or notMet` |
| `dispute` | disputer | — | marks the answer disputed | `only the disputer`; `there is no answer to dispute`; `too late to dispute` |
| `review` | reviewer | `answer: Answer` | writes the last word | `only the reviewer`; `there is no dispute to review`; `too late to review`; `an answer is met or notMet` |
| `outcome` | anyone, other contracts | `id: Bytes<32>` | returns the answer; changes nothing | `the stage and the answer on the ledger don't agree` |
| `fund` | anyone | — | takes the exact amount in | `this pot has had its money`; `there is already an answer, or the time to answer is over`; `backstopAt must be at least 7 days after the last possible answer`; `backstopAt is more than 400 days away` |
| `release` | anyone | — | pays the beneficiary | `the answer is not final`; `the answer is not met`; `the answer names a winner, and this pot has one beneficiary`; `there is no money in this pot` |
| `refund` | anyone | — | pays the sponsor back | `the answer is not final`; `the answer is not against paying` |
| `backstop` | anyone | — | pays the sponsor back | `backstopAt has not come yet` |

## Witnesses

| Witness | Returns | From private state |
|---|---|---|
| `secret` | `Bytes<32>` | the caller's own secret |

## Privacy invariants

- Never on chain: the secret of the judge, the disputer or the reviewer. → `judgeSecret`, `disputerSecret`, `reviewerSecret`

## Accepted leaks

- The amount, both addresses, the dates, the three key codes, the answer, and whether and when somebody objected.
- Circuit names say who acted: judge, disputer or reviewer.
- A code of a short rules text or of guessable evidence can be guessed. Add a random part.
- The same secret used for two cases gives the same key code. Use a fresh one per case.

## Out of scope

- Several judges, winners by name, sealed amounts, replacing a lost key.
