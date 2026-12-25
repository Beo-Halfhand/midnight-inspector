# Inspector 0.1 · the design

**What it is.** Somebody puts money in a pot. A judge says yes or no. A named person can object, and a named reviewer then decides. The pot pays only when the answer can't change any more, and only once.

Two contracts: **Inspector** (one question, one answer) and **Payout** (one pot, which asks Inspector). One contract holds one case. Two cases are two contracts.

## Who may do what, and when

All dates are fixed when the contract is deployed. Nobody can move them.

| Who | May | When |
|---|---|---|
| **Judge** (one key) | answer `met` or `not met`, once, with a code of the evidence | before `answerBy` |
| **Disputer** (one key) | object, once. No reason needed | after the answer, before `disputeBy` |
| **Reviewer** (one key) | say `met` or `not met`, once. That is the last word | after an objection, before `reviewBy` |
| **Anybody** | fund the pot with the exact amount, once | before there is an answer |
| **Anybody** | make the pot pay the beneficiary | the answer is final and `met` |
| **Anybody** | make the pot pay the sponsor back | the answer is final and `not met` or `unproven` |
| **Anybody** | make the pot pay the sponsor back without asking anyone | from `backstopAt` on |

"Anybody" is safe there: the two addresses are fixed, and the caller can't choose where the money goes.

## When is an answer final?

| What happened | The answer | Final |
|---|---|---|
| Judge answered, nobody objected | the judge's | from `disputeBy` on |
| Objection, reviewer decided | the reviewer's | at once |
| **Judge never shows up** | `unproven` | from `answerBy` on: sponsor gets the money back |
| **Disputer never shows up** | the judge's stands, also if it is wrong | from `disputeBy` on |
| **Reviewer never shows up** | `unproven`, not the judge's | from `reviewBy` on: sponsor gets the money back |
| **Nobody presses pay** | stays as it is | from `backstopAt` on anybody can send it back to the sponsor, **also when the answer was `met`** |

A final answer never changes. Nobody has to press a button to end a silent case.

## The rules on the dates

- `answerBy`, then `disputeBy`, then `reviewBy`, each at least 1 hour after the one before.
- `backstopAt` is at least 7 days after `reviewBy`, so a winner has a week to collect. When the money goes in, it is at most 400 days away, so a typing mistake can't lock the money for ever.
- An early answer doesn't pay early: without an objection everybody waits for `disputeBy`. That is the price of fixed dates.

## The pot checks before it takes money

It asks Inspector first. It refuses the money if Inspector's question isn't the one written in the pot, if there is already an answer, if time is up, or if the dates don't fit. In the published code the only ways out are the three above. Whether the pot in front of you is that code, you must check yourself:

## Before you put money in, check

The deployer wrote the pot. The pot can't warn you about its own deployer.

1. **Both contracts are the published code and nothing more.** The same circuits, the same keys, no extra one, and nobody who can change them. An extra circuit can empty the pot. A second key hidden inside a published circuit counts as an extra too. And both must have started exactly as the published constructor makes them: the chain takes any first state, so a pot can be born saying it has its money, an Inspector can be born with an answer, and the right numbers can stand there in a form that the circuits can't read. `./case.sh check` looks at all this. For 2 and 3 it compares the chain with the file you were given; whether the file is what you agreed on, only you can say.
2. **The question is the one you agreed on.** Work out its code (`about`) yourself from the full terms.
3. **The amount, both addresses and `backstopAt`.** Money that goes back goes to the **sponsor's address**, not to whoever paid it in.
4. **All three people said yes themselves,** to this contract address. Anybody can write in a key that nobody holds, or deploy a second Inspector with the same terms. Judge, disputer and reviewer look only at the address in the pot.

## What the contract can't stop

- **The judge lies and the disputer sleeps.** The lie pays.
- **The reviewer is the judge's friend**, or the same person with a second key. Three keys are not three people.
- **The disputer has a friend in the reviewer.** Objecting and staying silent is enough to send the money back to the sponsor. So don't make the sponsor the disputer unless the reviewer is really independent.
- **Only one person can object.** The other side has nobody. If the judge wrongly says `not met` and the disputer likes that, it stands.
- **Other code**, in the pot or in Inspector, now or later. See the list above.
- **A judge who stays silent.** The sponsor gets the money back, and nobody can object to silence.
- **A network upgrade that stops accepting old contracts.** Then no way out works, the backstop included. So keep real money in for weeks, not for 400 days.
- **A stolen or lost key.** No key can be replaced. A lost one counts as "never shows up".
- **Somebody blocks the network for longer than a window.**

## What everybody can see

Everything about the case: the amount, both addresses, the wallet that paid, the three key codes, the dates, the answer, who objected (which role) and when. Not: the rules text and the evidence, only their codes. A code of something short can be guessed, so add a random part to it.

## What Ground Fault says

Ground Fault is our own checker for what a design gives away. Run on `designs/payout.json` and on the card. Three findings, all accepted, because this first version hides nothing:

- Anybody can see who did what, and which wallet paid.
- Anybody can tell money going in from money going back.

It checks what leaks. It doesn't check who gets the money; the tests do that.
