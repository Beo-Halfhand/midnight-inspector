// The Payout with the Inspector behind it: the money. Written from DESIGN.md and INTERFACE.md, without the source.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createInitialQueryContext, CostModel } from '@midnight-ntwrk/compact-runtime';
import { refused, moneyOf, bytes32 } from './sim.mjs';
import {
  T0, HOUR, DAY, ZERO, NONE, MET, NOTMET, POT, STORIES, AMOUNT,
  aboutOf, anyone, makeTerms, makeCase, makePot, outcome, decide, dispute, review,
  plant, plantCells, plantStateOf, cells, cellThatDiffers,
} from './helpers.mjs';

const HAD = /this pot has had its money/, OTHER = /the answer is about another question/, NO_MONEY = /there is no money in this pot/;
const ANSWER_THERE = /there is already an answer, or the time to answer is over/;
const NOT_FINAL = /the answer is not final/, NOT_MET = /the answer is not met/, NOT_AGAINST = /the answer is not against paying/;
const TOO_EARLY = /backstopAt has not come yet/, SEVEN = /backstopAt must be at least 7 days after/, FAR = /more than 400 days away/;
const either = (...r) => new RegExp(r.map((x) => x.source).join('|'));

const go = (p, circuit) => p.w.call(anyone, circuit);
const build = (p, circuit) => p.w.build(anyone, circuit);
const holds = (p, amount, state, note) => {
  assert.equal(p.w.holdings(), amount, note);
  assert.equal(p.w.state().state, POT[state], note);
};
const funded = async (over = {}, caseOver = {}, opts) => {
  const c = await makeCase(caseOver, opts);
  const p = await makePot(c, over);
  await go(p, 'fund');
  holds(p, p.amount, 'funded');
  return { c, p };
};
const cameOut = (tx, p, to) => assert.deepEqual(moneyOf(tx), { received: 0n, sent: [{ to, kind: 'user', amount: p.amount }] });
// sim.mjs books the money a transaction declares and doesn't compare that with what its steps do when replayed. So this
// replays the steps with nothing declared and returns the money moves they make by themselves.
const replayed = (p, tx) => {
  const e = tx.proofData, qc = createInitialQueryContext(e.initialQueryContext.state, p.w.address, Number(p.w.now), '00'.repeat(32));
  const none = { ...e.finalQueryContext.effects, unshieldedInputs: new Map(), unshieldedOutputs: new Map(), claimedUnshieldedSpends: new Map() };
  return qc.runTranscript({ gas: tx.gas.at(-1), effects: none, program: e.publicTranscript }, CostModel.initialCostModel()).effects;
};
const EXITS = ['release', 'refund', 'backstop'];
const destination = (p, exit) => (exit === 'release' ? p.toBeneficiary : p.toSponsor);
/** By the design: why this exit is closed for a funded pot now ([] = open). */
const closed = (exit, s, t, now) => {
  if (exit === 'backstop') return now >= t.backstopAt ? [] : [TOO_EARLY];
  const final = now >= s.finalFrom(t);
  const paysHere = exit === 'release' ? s.answer === MET : s.answer !== MET;
  const wrongWay = exit === 'release' ? NOT_MET : NOT_AGAINST;
  if (final) return paysHere ? [] : [wrongWay];
  // not final: that is always a reason; the answer so far may be a second one
  const soFar = s.judged ?? NONE;
  const secondReason = exit === 'release' ? soFar !== MET : soFar !== NOTMET;
  return secondReason ? [NOT_FINAL, wrongWay] : [NOT_FINAL];
};

describe('Payout: what may be deployed', () => {
  test('a good pot starts waiting, empty, with exactly what was given', async () => {
    const c = await makeCase(), p = await makePot(c), s = p.w.state();
    holds(p, 0n, 'waiting');
    for (const k of ['judge', 'caseId', 'about', 'amount', 'beneficiary', 'sponsor', 'backstopAt']) assert.deepEqual(s[k], p[k], k);
  });
  test('amount 0: refused; amount 1 and the largest amount work all the way through', async () => {
    const c = await makeCase();
    assert.ok(await refused(() => makePot(c, { amount: 0n }), /the amount must be above zero/));
    for (const amount of [1n, 2n ** 64n - 1n]) {
      const { c: d, p } = await funded({ amount });
      d.w.at(d.terms.answerBy);
      cameOut(await go(p, 'refund'), p, p.toSponsor);
      holds(p, 0n, 'refunded');
    }
  });
  test('an empty "about": refused', async () => {
    const c = await makeCase();
    assert.ok(await refused(() => makePot(c, { about: ZERO }), /the pot must say what the answer is about/));
  });
  test('beneficiary and sponsor the same: refused', async () => {
    const c = await makeCase(), a = { bytes: bytes32() };
    assert.ok(await refused(() => makePot(c, { beneficiary: a, sponsor: a }), /must be two addresses/));
  });
});

describe('Payout: the money goes in once, the exact amount', () => {
  test('anybody funds it: exactly the amount in, nothing out, and Inspector holds nothing', async () => {
    const c = await makeCase(), p = await makePot(c);
    const tx = await p.w.call(c.stranger, 'fund');
    assert.deepEqual(moneyOf(tx), { received: AMOUNT, sent: [] });
    holds(p, AMOUNT, 'funded');
    assert.equal(c.w.holdings(), 0n);
    for (const k of ['judge', 'caseId', 'about', 'amount', 'beneficiary', 'sponsor', 'backstopAt']) assert.deepEqual(p.w.state()[k], p[k], k);
  });
  test('the exact amount is part of the transaction\'s own steps, not only of what it declares', async () => {
    const c = await makeCase(), p = await makePot(c);
    const f = replayed(p, await build(p, 'fund'));
    assert.deepEqual([...f.unshieldedInputs.values()], [AMOUNT]);
    assert.equal(f.unshieldedOutputs.size, 0);
  });
  test('twice: refused, and so is the second of two in one block', async () => {
    const c = await makeCase(), p = await makePot(c);
    const [x, y] = [await build(p, 'fund'), await build(p, 'fund')];
    assert.equal(p.w.land(x), true); assert.equal(p.w.land(y), false);
    holds(p, AMOUNT, 'funded');
    assert.ok(await refused(() => go(p, 'fund'), HAD));
    holds(p, AMOUNT, 'funded');
  });
  test('answerBy to the second: one before yes, on it no, one after no', async () => {
    const c = await makeCase(), p = await makePot(c);
    for (const t of [0n, 1n, DAY]) { c.w.at(c.terms.answerBy + t); assert.ok(await refused(() => go(p, 'fund'), ANSWER_THERE), `${t}`); }
    const d = await makeCase(), q = await makePot(d);
    d.w.at(d.terms.answerBy - 1n);
    await go(q, 'fund');
    holds(q, AMOUNT, 'funded');
  });
  test('built in time, landing at answerBy: refused, no money taken', async () => {
    const c = await makeCase(), p = await makePot(c);
    c.w.at(c.terms.answerBy - 1n);
    const tx = await build(p, 'fund');
    c.w.at(c.terms.answerBy);
    assert.equal(p.w.land(tx), false);
    holds(p, 0n, 'waiting');
  });
  test('after an answer, whatever it is and however far the case has got: refused', async () => {
    for (const s of STORIES.filter((x) => x.judged)) {
      const c = await makeCase(), p = await makePot(c);
      await s.play(c);
      for (const at of [T0, c.terms.answerBy - 1n, c.terms.disputeBy, c.terms.reviewBy]) { c.w.at(at); assert.ok(await refused(() => go(p, 'fund'), ANSWER_THERE), s.name); }
      holds(p, 0n, 'waiting');
    }
  });
  test('funding and the answer in one block: money first is fine, answer first and the money stays out', async () => {
    for (const answer of [MET, NOTMET]) for (const moneyFirst of [true, false]) {
      const c = await makeCase(), p = await makePot(c);
      const f = await build(p, 'fund'), d = await c.w.build(c.judge, 'decide', answer, c.evidence);
      if (moneyFirst) { assert.equal(p.w.land(f), true); assert.equal(c.w.land(d), true); holds(p, AMOUNT, 'funded'); }
      else { assert.equal(c.w.land(d), true); assert.equal(p.w.land(f), false); holds(p, 0n, 'waiting'); }
    }
  });
});

describe('Payout: the pot checks before it takes money', () => {
  test('any one of the seven terms is different from what the pot was made for: refused', async () => {
    const c = await makeCase();
    for (const k of Object.keys(c.terms)) {
      const v = c.terms[k], other = aboutOf({ ...c.terms, [k]: typeof v === 'bigint' ? v + 1n : bytes32() });
      for (const over of [{ caseId: other, about: other }, { caseId: other }, { about: other }]) {
        const p = await makePot(c, over);
        assert.ok(await refused(() => go(p, 'fund'), OTHER), `${k}: ${Object.keys(over)}`);
        holds(p, 0n, 'waiting');
      }
    }
  });
  test('a case number that is empty or nobody\'s, or a pot pointed at somebody else\'s Inspector: refused', async () => {
    const c = await makeCase(), d = await makeCase({}, { calls: [c.w] });
    for (const [on, over] of [[c, { caseId: ZERO }], [c, { caseId: bytes32() }], [d, { caseId: c.about, about: c.about }], [d, { about: c.about }], [d, { caseId: c.about }]]) {
      const p = await makePot(on, over);
      assert.ok(await refused(() => go(p, 'fund'), OTHER));
    }
  });
  test('backstopAt: 7 days after reviewBy yes, one second less no, before the case ends no, 0 no', async () => {
    const c = await makeCase(), r = c.terms.reviewBy;
    await go(await makePot(c, { backstopAt: r + 7n * DAY }), 'fund');
    for (const backstopAt of [r + 7n * DAY - 1n, r + 1n, r, r - 1n, c.terms.answerBy, 0n]) {
      const p = await makePot(c, { backstopAt });
      assert.ok(await refused(() => go(p, 'fund'), SEVEN), `${backstopAt - r}`);
      holds(p, 0n, 'waiting');
    }
  });
  test('7 days are counted from reviewBy, not from an earlier date', async () => {
    const c = await makeCase({ reviewBy: T0 + 30n * DAY });
    for (const from of [c.terms.answerBy, c.terms.disputeBy]) assert.ok(await refused(async () => go(await makePot(c, { backstopAt: from + 7n * DAY }), 'fund'), SEVEN));
  });
  test('backstopAt: exactly 400 days away when the money goes in yes, one second more no, until that second has passed', async () => {
    const c = await makeCase(), max = 400n * DAY;
    await go(await makePot(c, { backstopAt: T0 + max }), 'fund');
    const p = await makePot(c, { backstopAt: T0 + max + 1n });
    assert.ok(await refused(() => go(p, 'fund'), FAR));
    assert.ok(await refused(async () => go(await makePot(c, { backstopAt: 2n ** 64n - 1n }), 'fund'), FAR));
    c.w.at(T0 + 1n);
    const tx = await build(p, 'fund');                      // built by somebody whose clock runs ahead ...
    c.w.at(T0);
    assert.equal(p.w.land(tx), false, '... the chain uses its own clock');
    c.w.at(T0 + 1n);
    await go(p, 'fund');
    holds(p, AMOUNT, 'funded');
  });
});

describe('Payout: every way a case can go, every way out, to the second', () => {
  for (const s of STORIES) test(`${s.name}: who gets the money, and from when`, async () => {
    const { c, p } = await funded();
    await s.play(c);
    const t = { ...c.terms, backstopAt: p.backstopAt };
    const dates = [t.answerBy, t.disputeBy, t.reviewBy, t.backstopAt].flatMap((x) => [x - 1n, x, x + 1n]);
    for (const at of [T0, ...dates, t.backstopAt + 3000n * DAY]) {
      c.w.at(at);
      for (const exit of EXITS) {
        const why = closed(exit, s, t, at), note = `${exit} at ${at - T0} s`;
        if (why.length) assert.ok(await refused(() => build(p, exit), either(...why)), note);
        else cameOut(await build(p, exit), p, destination(p, exit));
      }
      holds(p, AMOUNT, 'funded', 'building alone moves nothing');
    }
  });
  for (const s of STORIES) test(`${s.name}: it pays at the first second, once, and never again`, async () => {
    const { c, p } = await funded();
    await s.play(c);
    const exit = s.answer === MET ? 'release' : 'refund', end = s.answer === MET ? 'paid' : 'refunded';
    c.w.at(s.finalFrom(c.terms));
    cameOut(await p.w.call(c.stranger, exit), p, destination(p, exit));
    holds(p, 0n, end);
    assert.equal(c.w.holdings(), 0n);
    for (const at of [c.w.now, c.terms.reviewBy, p.backstopAt, p.backstopAt + DAY]) {
      if (at < c.w.now) continue;
      c.w.at(at);
      assert.ok(await refused(() => go(p, exit), NO_MONEY));
      assert.ok(await refused(() => go(p, exit === 'release' ? 'refund' : 'release'), either(NO_MONEY, NOT_MET, NOT_AGAINST)));
      assert.ok(await refused(() => go(p, 'backstop'), at < p.backstopAt ? either(NO_MONEY, TOO_EARLY) : NO_MONEY));
      assert.ok(await refused(() => go(p, 'fund'), either(HAD, ANSWER_THERE)));
    }
    holds(p, 0n, end);
  });
  test('an early answer doesn\'t pay early', async () => {
    const { c, p } = await funded();
    await decide(c, MET);
    for (const at of [T0, c.terms.answerBy, c.terms.disputeBy - 1n]) { c.w.at(at); assert.ok(await refused(() => go(p, 'release'), NOT_FINAL)); }
    c.w.at(c.terms.disputeBy);
    await go(p, 'release');
    holds(p, 0n, 'paid');
  });
  test('built by somebody whose clock runs ahead: the chain refuses every way out until its own clock is there', async () => {
    const set = [
      ['refund', async () => {}, (c) => c.terms.answerBy],
      ['release', (c) => decide(c, MET), (c) => c.terms.disputeBy],
      ['refund', (c) => decide(c, NOTMET), (c) => c.terms.disputeBy],
      ['refund', async (c) => { await decide(c, MET); await dispute(c); }, (c) => c.terms.reviewBy],
      ['backstop', async () => {}, (c, p) => p.backstopAt],
    ];
    for (const [exit, play, when] of set) {
      const { c, p } = await funded();
      await play(c);
      const at = when(c, p);
      c.w.at(at);
      const tx = await build(p, exit);
      c.w.at(at - 1n);
      assert.equal(p.w.land(tx), false, exit);
      holds(p, AMOUNT, 'funded');
      c.w.at(at);
      assert.equal(p.w.land(tx), true, `${exit}, in time`);
      holds(p, 0n, exit === 'release' ? 'paid' : 'refunded');
    }
  });
  test('the address and the full amount are part of the transaction\'s own steps, not only of what it declares', async () => {
    for (const exit of EXITS) {
      const { c, p } = await funded();
      await decide(c, exit === 'refund' ? NOTMET : MET);
      c.w.at(exit === 'backstop' ? p.backstopAt : c.terms.disputeBy);
      const f = replayed(p, await build(p, exit));
      assert.equal(f.unshieldedInputs.size, 0);
      assert.deepEqual([...f.unshieldedOutputs.values()], [AMOUNT]);
      assert.deepEqual([...f.claimedUnshieldedSpends].map(([[, to], amount]) => [to.tag, to.address, amount]), [['user', destination(p, exit), AMOUNT]]);
    }
  });
});

describe('Payout: a pot that never got its money', () => {
  test('no way out opens, whatever the answer, and it can\'t be funded any more', async () => {
    for (const s of STORIES) {
      const c = await makeCase(), p = await makePot(c);
      await s.play(c);
      const right = s.answer === MET ? 'release' : 'refund';
      c.w.at(s.finalFrom(c.terms));
      assert.ok(await refused(() => go(p, right), NO_MONEY), s.name);
      c.w.at(p.backstopAt);
      for (const exit of [right, 'backstop']) assert.ok(await refused(() => go(p, exit), NO_MONEY), s.name);
      assert.ok(await refused(() => go(p, 'fund'), either(ANSWER_THERE, SEVEN, FAR)));
      holds(p, 0n, 'waiting');
    }
  });
});

describe('Payout: the backstop', () => {
  test('to the second, for the sponsor, without asking Inspector, also when the answer was met', async () => {
    for (const s of STORIES) {
      const { c, p } = await funded();
      await s.play(c);
      c.w.at(p.backstopAt - 1n);
      assert.ok(await refused(() => go(p, 'backstop'), TOO_EARLY));
      c.w.at(p.backstopAt);
      const tx = await p.w.call(c.stranger, 'backstop');
      assert.equal(tx.trace.length, 1, 'no other contract is called');
      cameOut(tx, p, p.toSponsor);
      holds(p, 0n, 'refunded', s.name);
      for (const exit of EXITS) assert.ok(await refused(() => go(p, exit), either(NO_MONEY, NOT_MET, NOT_AGAINST)));
      assert.ok(await refused(() => go(p, s.answer === MET ? 'release' : 'refund'), NO_MONEY));
      assert.ok(await refused(() => go(p, 'backstop'), NO_MONEY));
      holds(p, 0n, 'refunded');
    }
  });
  test('it works when Inspector is gone or answers nonsense', async () => {
    const { c, p } = await funded();
    plant(c.w, [[c.terms.disputeBy, 1n]]);                 // Inspector now refuses to say anything
    c.w.at(p.backstopAt);
    assert.ok(await refused(() => go(p, 'refund')));
    await go(p, 'backstop');
    holds(p, 0n, 'refunded');
  });
  test('a winner who comes after backstopAt still gets paid, as long as nobody sent it back first', async () => {
    const { c, p } = await funded();
    await decide(c, MET);
    c.w.at(p.backstopAt + 30n * DAY);
    cameOut(await go(p, 'release'), p, p.toBeneficiary);
    holds(p, 0n, 'paid');
  });
});

describe('Payout: ways out racing in one block', () => {
  // Every pair of exits that can both be built on the same state, in both orders: at backstopAt all that are ever open are.
  for (const s of STORIES) test(`${s.name}: one of any two gets out, the money leaves once`, async () => {
    const open = [s.answer === MET ? 'release' : 'refund', 'backstop'];
    for (const first of open) for (const second of open) {
      const { c, p } = await funded();
      await s.play(c);
      c.w.at(p.backstopAt);
      const x = await build(p, first), y = await build(p, second);
      assert.equal(p.w.land(x), true); assert.equal(p.w.land(y), false, `${first}, then ${second}`);
      cameOut(x, p, destination(p, first));
      holds(p, 0n, first === 'release' ? 'paid' : 'refunded');
    }
  });
  test('release and refund are never both open: not for any case, not at any date', async () => {
    for (const s of STORIES) {
      const { c, p } = await funded();
      await s.play(c);
      for (const at of [T0, c.terms.answerBy, c.terms.disputeBy, c.terms.reviewBy, p.backstopAt]) {
        c.w.at(at);
        const ok = [];
        for (const exit of ['release', 'refund']) { try { await build(p, exit); ok.push(exit); } catch (e) { assert.match(e.message, either(NOT_FINAL, NOT_MET, NOT_AGAINST)); } }
        assert.ok(ok.length <= 1, s.name);
      }
    }
  });
  test('the last-second objection against a payment: the payment can\'t be built before disputeBy, nor the objection land after', async () => {
    const { c, p } = await funded();
    await decide(c, MET);
    c.w.at(c.terms.disputeBy - 1n);
    const objection = await c.w.build(c.disputer, 'dispute');
    assert.ok(await refused(() => build(p, 'release'), NOT_FINAL));
    c.w.at(c.terms.disputeBy);
    const pay = await build(p, 'release');
    assert.equal(c.w.land(objection), false);
    assert.equal(p.w.land(pay), true);
    holds(p, 0n, 'paid');
  });
  test('a payment built ahead of time is dead once the objection has landed', async () => {
    const { c, p } = await funded();
    await decide(c, MET);
    c.w.at(c.terms.disputeBy);
    const early = await build(p, 'release');                // clock running ahead
    c.w.at(c.terms.disputeBy - 1n);
    await dispute(c);
    c.w.at(c.terms.disputeBy);
    assert.equal(p.w.land(early), false);
    holds(p, AMOUNT, 'funded');
  });
  test('a refund for a silent judge, built ahead of time, is dead once the judge has answered', async () => {
    const { c, p } = await funded();
    c.w.at(c.terms.answerBy);
    const early = await build(p, 'refund');
    c.w.at(c.terms.answerBy - 1n);
    await decide(c, MET);
    c.w.at(c.terms.answerBy);
    assert.equal(p.w.land(early), false);
    c.w.at(c.terms.disputeBy);
    await go(p, 'release');
    holds(p, 0n, 'paid');
  });
  test('pots of separate cases: funded in one block, paid out in one block, each its own way', async () => {
    const cases = [], pots = [];
    for (let i = 0; i < 4; i++) cases.push(await makeCase({}, { calls: i ? [cases[i - 1].w] : [] }));
    for (const [i, c] of cases.entries()) pots.push(await makePot(c, { amount: 1000n + BigInt(i) }));
    const all = async (circuit) => {
      const txs = [];
      for (const [i, p] of pots.entries()) txs.push(await build(p, circuit(i)));
      for (const i of [2, 0, 3, 1]) assert.equal(pots[i].w.land(txs[i]), true, `pot ${i}`);
    };
    await all(() => 'fund');
    for (const [i, c] of cases.entries()) if (i) await decide(c, i % 2 ? MET : NOTMET);   // case 0: the judge never shows up
    cases[0].w.at(cases[0].terms.disputeBy);
    await all((i) => (i % 2 ? 'release' : 'refund'));
    for (const [i, p] of pots.entries()) holds(p, 0n, i % 2 ? 'paid' : 'refunded');
  });
  test('two pots on one case: both are funded and both pay, in one block', async () => {
    const c = await makeCase(), p = await makePot(c), q = await makePot(c, { amount: 7n });
    for (const circuit of ['fund', 'release']) {
      const x = await build(p, circuit), y = await build(q, circuit);
      assert.equal(p.w.land(x), true); assert.equal(q.w.land(y), true);
      if (circuit === 'fund') { holds(p, AMOUNT, 'funded'); holds(q, 7n, 'funded'); await decide(c, MET); c.w.at(c.terms.disputeBy); }
    }
    holds(p, 0n, 'paid'); holds(q, 0n, 'paid');
  });
  test('an answer in one case doesn\'t disturb funding another in the same block', async () => {
    const c = await makeCase(), d = await makeCase({}, { calls: [c.w] }), p = await makePot(c);
    const f = await build(p, 'fund'), a = await d.w.build(d.judge, 'decide', MET, d.evidence);
    assert.equal(d.w.land(a), true); assert.equal(p.w.land(f), true);
    holds(p, AMOUNT, 'funded');
  });
});

describe('Payout: planted first states', () => {
  // [what, the term planted in Inspector, its value]; the pot is made for exactly those terms
  const badTerms = [
    ['the judge is also the disputer', (t) => ['disputer', t.judge]],
    ['the judge is also the reviewer', (t) => ['reviewer', t.judge]],
    ['the disputer is also the reviewer', (t) => ['reviewer', t.disputer]],
    ['one second short of an hour to object', (t) => ['disputeBy', t.answerBy + HOUR - 1n]],
    ['one second short of an hour to review', (t) => ['reviewBy', t.disputeBy + HOUR - 1n]],
    ['disputeBy before answerBy', (t) => ['disputeBy', t.answerBy - HOUR]],
    ['reviewBy before disputeBy', (t) => ['reviewBy', t.disputeBy - HOUR]],
  ];
  for (const [what, change] of badTerms) test(`an Inspector where ${what}: the pot takes no money`, async () => {
    const c = await makeCase();
    const [k, v] = change(c.terms);
    plant(c.w, [[c.terms[k], v]]);
    c.terms = { ...c.terms, [k]: v }; c.about = aboutOf(c.terms);
    assert.deepEqual(c.w.state().terms, c.terms, 'planted as meant');
    const p = await makePot(c);
    assert.ok(await refused(() => go(p, 'fund'), /three keys|at least an hour after|answerBy must be set/));
    holds(p, 0n, 'waiting');
  });
  test('an Inspector deployed with the answer already in it: the pot takes no money', async () => {
    for (const s of STORIES.filter((x) => x.judged)) {
      const played = await makeCase(), c = await makeCase({}, { from: played });
      await s.play(played);
      plantStateOf(played.w, c.w);
      const p = await makePot(c);
      assert.ok(await refused(() => go(p, 'fund'), ANSWER_THERE), s.name);
      holds(p, 0n, 'waiting');
    }
  });
  test('an Inspector whose stage and answer don\'t go together: the pot takes no money', async () => {
    const base = makeTerms(), three = [];
    for (let i = 0; i < 3; i++) three.push(await makeCase({}, { from: base }));
    three[1].evidence = three[2].evidence = three[0].evidence;
    await decide(three[0], MET); await decide(three[1], NOTMET); await decide(three[2], MET); await dispute(three[2]);
    const said = cellThatDiffers(three[0].w, three[1].w), stage = cellThatDiffers(three[0].w, three[2].w);
    for (const [st, sa] of [[0n, 1n], [0n, 2n], [0n, 3n], [1n, 0n], [1n, 3n], [2n, 0n], [2n, 3n], [3n, 0n], [3n, 3n]]) {
      const c = await makeCase(), p = await makePot(c);
      plantCells(c.w, [[stage, st], [said, sa]]);
      assert.ok(await refused(() => go(p, 'fund'), /failed assert/), `stage ${st}, said ${sa}`);
      holds(p, 0n, 'waiting');
    }
  });
  test('a pot whose own setup its constructor would refuse: it takes no money', async () => {
    for (const [what, swap, why] of [
      ['amount 0', (p) => [p.amount, 0n], /the amount must be above zero/],
      ['one address twice', (p) => [p.sponsor.bytes, p.beneficiary.bytes], /must be two addresses/],
    ]) {
      const c = await makeCase(), p = await makePot(c);
      plant(p.w, [swap(p)]);
      assert.ok(await refused(() => go(p, 'fund'), why), what);
    }
    // no question at all, and a case nobody knows: Inspector's "all zero" must not pass for a match
    const c = await makeCase(), about = bytes32(), p = await makePot(c, { about, caseId: bytes32() });
    plant(p.w, [[about, ZERO]]);
    assert.deepEqual(p.w.state().about, ZERO);
    assert.ok(await refused(() => go(p, 'fund'), either(/the pot must say what the answer is about/, OTHER)));
    holds(p, 0n, 'waiting');
  });
  const stateCell = async () => {
    const c = await makeCase(), p = await makePot(c), before = cells(p.w);
    await go(p, 'fund');
    const after = cells(p.w), d = before.map((_, i) => i).filter((i) => before[i] !== after[i]);
    assert.equal(d.length, 1);
    return d[0];
  };
  test('a pot that says it is funded and isn\'t: nothing comes out, by any way, and it takes no money', async () => {
    const at = await stateCell();
    for (const [exit, answer] of [['release', MET], ['refund', NOTMET], ['backstop', MET]]) {
      const c = await makeCase(), p = await makePot(c);
      plantCells(p.w, [[at, BigInt(POT.funded)]]);
      assert.ok(await refused(() => go(p, 'fund'), HAD));
      await decide(c, answer);
      c.w.at(p.backstopAt);
      assert.ok(await refused(() => go(p, exit), /the chain would refuse|holds 0/), exit);
      holds(p, 0n, 'funded');
    }
  });
  test('a pot that says it has paid takes no money, though its case is still open', async () => {
    const at = await stateCell();
    for (const state of ['paid', 'refunded']) {
      const c = await makeCase(), p = await makePot(c);
      plantCells(p.w, [[at, BigInt(POT[state])]]);
      assert.ok(await refused(() => go(p, 'fund'), HAD), state);
      c.w.at(c.terms.answerBy);
      assert.ok(await refused(() => go(p, 'refund'), NO_MONEY), state);
      c.w.at(p.backstopAt);
      assert.ok(await refused(() => go(p, 'backstop'), NO_MONEY), state);
    }
  });
  test('a pot that says it is funded and asks about another case: release and refund stay shut', async () => {
    const at = await stateCell();
    for (const answer of [MET, NOTMET]) for (const over of [{ caseId: bytes32() }, { about: bytes32() }, { caseId: ZERO }]) {
      const c = await makeCase(), p = await makePot(c, over);
      plantCells(p.w, [[at, BigInt(POT.funded)]]);
      await decide(c, answer);
      c.w.at(c.terms.disputeBy);
      const exit = answer === MET ? 'release' : 'refund';
      assert.ok(await refused(() => build(p, exit), 'caseId' in over ? either(OTHER, NOT_FINAL) : OTHER));
    }
  });
});

describe('Payout: known limits, shown happening', () => {
  const pays = async (p, exit) => { cameOut(await go(p, exit), p, destination(p, exit)); };
  test('known limit: the judge lies, the disputer sleeps, the lie pays', async () => {
    const { c, p } = await funded();
    await decide(c, MET);                                   // the work was never done
    c.w.at(c.terms.disputeBy);
    await pays(p, 'release');
  });
  test('known limit: the reviewer is a friend and turns a true answer round', async () => {
    const { c, p } = await funded();
    await decide(c, NOTMET); await dispute(c); await review(c, MET);
    await pays(p, 'release');
  });
  test('known limit: the reviewer is the judge\'s friend, and the objection was for nothing', async () => {
    const { c, p } = await funded();
    await decide(c, MET); await dispute(c); await review(c, MET);
    await pays(p, 'release');
  });
  test('known limit: objecting to a true "met" and a silent reviewer sends the money back to the sponsor', async () => {
    const { c, p } = await funded();
    await decide(c, MET); await dispute(c);
    c.w.at(c.terms.reviewBy);
    await pays(p, 'refund');
  });
  test('known limit: a wrong "not met" that the disputer likes stands', async () => {
    const { c, p } = await funded();
    await decide(c, NOTMET);
    for (const who of [c.stranger, c.judge, c.reviewer]) assert.ok(await refused(() => dispute(c, who), /only the disputer/));
    c.w.at(c.terms.disputeBy);
    await pays(p, 'refund');
  });
  test('known limit: a winner who doesn\'t collect before backstopAt can lose it to the sponsor', async () => {
    const { c, p } = await funded();
    await decide(c, MET);
    c.w.at(p.backstopAt);
    await pays(p, 'backstop');
    assert.ok(await refused(() => go(p, 'release'), NO_MONEY));
  });
  test('known limit: an Inspector somebody can change after the funding pays whom they like', async () => {
    const { c, p } = await funded();
    const twin = await makeCase({}, { from: c });
    await decide(twin, NOTMET); await dispute(twin); await review(twin, MET);
    plantStateOf(twin.w, c.w);                              // stands for: the owner of a changeable copy rewrites it
    assert.equal((await outcome(c)).final, true);
    await pays(p, 'release');
  });
});
