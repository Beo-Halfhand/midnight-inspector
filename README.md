# Inspector 0.1

This project is built on the Midnight Network.

Inspector holds money in a pot on Midnight until somebody signs off. It doesn't judge: people do, and the contracts keep to what they say and to the dates.

**It ran on two Midnight test networks: on Preview on 2026-12-24, and on Preprod on 2026-12-27. It isn't ready for mainnet, and it has not run there.** On Preprod four of five pots are over. The fifth waits until 2027-01-03 for [the way back after a week](#what-ran-on-preprod).

A judge says the work is done or it isn't. One named person can object, and a named reviewer then has the last word. If somebody never shows up, the dates decide. Nothing moves by itself: somebody has to send the money on, and anybody can.

## Know this first

- **One script played all three people** in every run so far. That tests the contracts. It says nothing about three people who don't know each other.
- **One way out has not finished on a public network yet:** the way back to the sponsor a week after the last date. On Preprod a pot is waiting for it. So far it has only run in tests, and on a [local chain whose clock we moved forward](evidence/local-1224/silent-ways.txt).
- **If the judge lies and nobody objects, the lie pays.** Three keys are not three people either: the reviewer can be the judge's friend. Pick them yourself.
- **Everything about a case is public:** the amount, the addresses, the dates, the answer, and that somebody objected. Only a code of your terms and of the evidence goes on the chain, not the text.
- **Nobody independent has audited it.**
- **A network upgrade could shut every way out,** if Midnight stops accepting old contracts. So don't leave money in for long.
- **Dates and keys can't be changed** after the start. A lost key counts as somebody who never shows up.
- **The command below works on a chain on your own computer only.** Nothing in here sets up your case on a public network, or for three people on three computers.

The rest of what it can't stop is in [DESIGN.md](DESIGN.md).

## Try it: a case of your own

You need [Docker](https://www.docker.com) (running, with 4 GB of memory), Node 22.12 or newer, and the [Compact tool](https://github.com/midnightntwrk/compact/releases) with compiler 0.37.0:

```sh
compact update 0.37.0 --no-set-default
```

Compact 0.38.0 builds the same keys, but the command here asks for 0.37.0. Compact 0.31.1 is too old for these contracts.

Then, in this folder:

```sh
./case.sh new "The bridge is painted by Friday"
```

That starts a small Midnight chain on your computer, builds the contracts, deploys an Inspector and a pot, checks both, and puts 10 test tNIGHT in. The first time takes some minutes, because it downloads about 2 GB. After that it takes about a minute. This runs on a practice chain on your own computer. What's on it stays there, so you need no wallet and no faucet.

You play everybody. The quickest way to a payment:

```sh
./case.sh answer not-met "photo 12"   # the judge says no
./case.sh object                      # somebody disagrees
./case.sh review met                  # the reviewer overrules the judge: final
./case.sh pay                         # the winner has the money
```

`./case.sh status` says where the case is and what can happen next. `./case.sh down` takes the chain away again, and all its cases.

Change the terms when you start a case:

```sh
./case.sh new "Ship 40 boxes" --amount 25 --answer 120 --object 60 --review 90
```

The numbers after `--answer`, `--object` and `--review` are the minutes each person has: at least 10 for the answer, at least 60 for the other two. `--winner` takes an address of the local chain. Without it, one is made up. `./case.sh` alone lists everything.

An early answer doesn't pay early. Without an objection the money moves only after the time to object is over, so that way takes over an hour. To see somebody stay silent sooner, use `--answer 10` and don't answer.

| What happens | Who gets the money | When |
|---|---|---|
| met, nobody objects | the winner | after the time to object |
| not met, nobody objects | the sponsor, back | after the time to object |
| somebody objects, the reviewer decides | whoever the reviewer says | at once |
| the judge never answers | the sponsor, back | after the time to answer |
| somebody objects, the reviewer never answers | the sponsor, back | after the time to review |
| nobody presses pay for a week after the last date | the sponsor can have it back with `./case.sh back`, also when the answer was met | from then on |

There is one chain per computer. A second copy of this folder uses the same one, and `down` in either copy takes it away from both.

`./case.sh down` leaves the `cases/` folder with the test keys, about 500 MB of packages and builds in this folder, and Docker's images.

To look at the local chain yourself, use the lookup further down with `http://127.0.0.1:28088/api/v4/graphql` and the transaction that `pay` prints.

The scripts need zsh. Tried on a Mac with an Apple chip, not on Linux.

## Before you put money in somebody else's pot

Whoever sets up a case gets a file, `cases/1/case.json`. It holds the words, the dates, the amount, the addresses and the two contracts, and no key. It never changes after the start. Ask for that file and no other. Then:

```sh
./case.sh check case.json
```

**If the case is yours: give away `case.json` and nothing else.** Not the folder, and not `keys.json`, which holds the secrets. What the judge looked at is in `evidence.json`; show it to whom you like.

The check reads both contracts and both deployments from the chain, and compares them with the file and with the contracts you built yourself. It also tries out, on your computer, whether the pot would take the money. The last lines are the answer: YES, NO, NOT YET (the words are missing in the file), TOO LATE, or COULD NOT CHECK. Only YES ends with exit code 0, also a YES with a WATCH OUT above it. It sends nothing, and it says until when a YES holds. The file can come from the other side, so read what it prints: is that what you agreed on? A YES is for the pot it names and no other.

**If you do the work and want to know whether the money is there:** the same check. It says TOO LATE to pay in, and how much the pot really holds.

A file with anything extra in it, or anything twice, gets no YES. Words can promise what the contracts don't do, and no computer can judge that: read them next to the lines below them. It warns about hidden characters and about many letters that only look like others, but no list of those is complete. If a word or a number matters, type it yourself and compare.

It believes the indexer it asks: on Preview that is Midnight's public one. If that shows no block from the last three minutes, or your clock is wrong, you get COULD NOT CHECK. It can't tell who is behind an address or a key, or whether the three people agreed. So ask them yourself, and name the Inspector address it prints.

**Money that goes back goes to the sponsor's address, not to whoever paid it in.** So pay in only if that address is yours, or belongs to somebody you trust.

You can't pay from the file yet: `./case.sh fund` pays only into pots that were set up in this folder.

To practise, set up a case and leave the pot empty: `./case.sh new "Mow the lawn" --no-money`, then `check`, then `./case.sh fund`. The files of our three Preview cases work too, and end with TOO LATE because those pots are done. Their words aren't in the files, so it says ONLY A CODE: `./case.sh check evidence/preview-1224/paid.json`.

The words themselves aren't on the chain. What is there is the SHA-256 of the words followed by 32 random bytes, `salt` in the file.

## What ran on Preprod

Five pots of 10 tNIGHT. Four ended as designed and are empty now. **The fifth is not over.**

| Pot | What happened | Who got the tNIGHT | Payment | Block |
|---|---|---|---|---|
| paid | the judge said met, nobody objected | the winner | `e81dda842c9bbeb287f11f23dff6057ba1f950d7b5b11d11b78c17aab76d793b` | 4019566 |
| flipped | the judge said met, somebody objected, the reviewer said not met | the sponsor, back | `fd13a3cdad0ff8215f10f49b3a10c254cbdb91a28e7c2c978e43d1d51fc025d7` | 4018027 |
| nobody | no judge ever came | the sponsor, back | `4a4960f257acfb82f3e40b50cd9630090c4ff49cb88de20789b46021681403ae` | 4019142 |
| silent reviewer | the judge said met, somebody objected, and the reviewer never came | the sponsor, back | `368c3ca002e6dd6a67aa76ef4eaa9377e26ea2a04b6dc718447bc589ec703055` | 4020262 |
| the week | the judge said met, and nobody presses pay | **nobody yet.** From 2027-01-03 it can go back to the sponsor | not yet | |

We also sent two forged answers: one from a stranger with their own key, and one from the judge with part of the proof wiped. Preprod's node refused both (`1010 Invalid Transaction, Custom error: 115`). A refused transaction leaves nothing on the chain, so for these two you have only our word.

The run has taken 26 transactions and 54.928 DUST so far. [All 26, and the ten contracts](evidence/preprod-1227/transactions.md), are in `evidence/`.

To look a payment up, put its hash behind `https://midnight-preprod.subscan.io/extrinsic/0x`. Dates here are Pacific time and Subscan shows UTC, so some of them say 2026-12-28 there. Midnight's own public indexer for Preprod is switched off, so the `curl` line further down works for Preview only, and `./case.sh check` can't read Preprod yet.

## What passed on Preview

Three pots of 10 tNIGHT. All ended as designed and are empty now.

| Pot | What happened | Who got the money | Payment | Block |
|---|---|---|---|---|
| paid | the judge said met, nobody objected | the winner | `118556733f1993514987ff68239b431f2c46ae483748896ac3b548ed07cb21fe` | 686505 |
| flipped | the judge said met, somebody objected, the reviewer said not met | the sponsor, back | `c78875f47a462d3bee4da8a64e5350d3f9cc3a47ecff0c75235b0108fed9046a` | 685334 |
| nobody | no judge ever came | the sponsor, back | `b182ed8e6fa0e1884e5479c787fdad6ddb856d1aa3c339d1162cd92230074384` | 685949 |

Before any money went in, we sent two forged answers: one from a stranger with their own key, and one from the judge with part of the proof wiped. Preview's node refused both (`1010 Invalid Transaction, Custom error: 115`). A refused transaction leaves nothing on the chain, so for these two you have only our word.

The run took 17 transactions and 33.167 DUST. [All 17](evidence/preview-1224/transactions.md), the [six contracts and what we read back](evidence/preview-1224/readback.txt), and [the same run found by walking the blocks, given only the addresses and the two refused ids](evidence/preview-1224/outside.txt) are in `evidence/`.

Look a payment up yourself:

```sh
curl -s https://indexer.preview.midnight.network/api/v4/graphql -H 'content-type: application/json' \
  -d '{"query":"{ transactions(offset:{hash:\"118556733f1993514987ff68239b431f2c46ae483748896ac3b548ed07cb21fe\"}) { block { height } ... on RegularTransaction { transactionResult { status } unshieldedCreatedOutputs { owner value } } } }"}'
```

## What is in here

| File | What it is |
|---|---|
| [DESIGN.md](DESIGN.md) | Who may do what and when, what to check before you put money in, what it can't stop. Read this before you use it |
| [INTERFACE.md](INTERFACE.md) | Every circuit and every refusal |
| `contracts/inspector.compact` | One question, one answer |
| `contracts/payout.compact` | One pot. It pays on any contract that answers in the shape of `contracts/Verdict1.compact`. Meter, another project of ours, uses the same two files |
| `published-keys.sha256` | The key of every circuit. Your build must give the same ones, and `./case.sh` stops if it doesn't |
| `lib/check.mjs` | The check behind `./case.sh check`, as a library |
| `case.sh`, `preview/case.mjs` | The command above |
| `preview/` | Also the program that did the Preview run. You don't need it for a case of your own |
| `card/`, `designs/` | The privacy card and settings the design was checked with |

## Tests

```sh
npm ci
compact update 0.31.1 --no-set-default   # one test wants a key in the old format
./all.sh                                 # builds everything, all tests, two runs on Midnight's ledger library
```

`test/check-file.test.mjs` and `test/check-changed.test.mjs` run the whole check on pots that lie and on 64 changed files, against a stand-in for the chain. Only an honest pot with an honest file gets a YES.

This needs a proof server 9.0.2 on port 6300. `./case.sh new` starts one if there is none. `./sweep-all.sh` plants bugs in the contracts and checks that the tests notice them; it takes much longer.

The runs on the ledger library don't check contract proofs: that library accepts a damaged one. Only a real node shows that a forged answer is refused, which is why the runs on Preview and Preprod tried it.

## Licence

[Apache 2.0](LICENSE). Made by Beo Halfhand, [halfhand.dev](https://halfhand.dev).
