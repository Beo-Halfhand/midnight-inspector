// The Inspector on its own: one question, one answer. Written from DESIGN.md and INTERFACE.md, without the source.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { refused, bytes32 } from './sim.mjs';
import {
  T0, HOUR, DAY, ZERO, NONE, MET, NOTMET, UNPROVEN, WAITING, ANSWERED, DISPUTED, REVIEWED, NAME, STORIES,
  roleId, aboutOf, person, anyone, makeTerms, makeCase, outcome, decide, dispute, review,
  plant, plantCells, cellThatDiffers, cells,
} from './helpers.mjs';

const ONLY = { decide: /only the judge/, dispute: /only the disputer/, review: /only the reviewer/ };
const WRONG_STAGE = { decide: /there is already an answer/, dispute: /there is no answer to dispute/, review: /there is no dispute to review/ };
const LATE = { decide: /too late to answer/, dispute: /too late to dispute/, review: /too late to review/ };
const NOT_AN_ANSWER = /an answer is met or notMet/;
const either = (...r) => new RegExp(r.map((x) => x.source).join('|'));
const argsOf = (c, step) => (step === 'decide' ? [MET, c.evidence] : step === 'review' ? [MET] : []);
const tryStep = (c, who, step) => c.w.build(who, step, ...argsOf(c, step));
const isFinal = async (c, answer, note) => {
  const o = await outcome(c);
  assert.equal(o.final, true, `${note ?? ''} should be final`);
  assert.equal(NAME[o.answer], NAME[answer], note);
  assert.deepEqual(o.about, c.about);
  assert.equal(o.endsBy, c.terms.reviewBy);
};
const isOpen = async (c, note) => {
  const o = await outcome(c);
  assert.equal(o.final, false, `${note ?? ''} should not be final`);
  assert.deepEqual(o.about, c.about);
  assert.equal(o.endsBy, c.terms.reviewBy);
  return o;
};
/** A fresh case brought to a stage, still long before every date. */
const atStage = async (stage, over) => {
  const c = await makeCase(over);
  if (stage >= ANSWERED) await decide(c, MET);
  if (stage >= DISPUTED) await dispute(c);
  if (stage >= REVIEWED) await review(c, NOTMET);
  assert.equal(c.w.state().stage, stage);
  return c;
};
const STAGE_FOR = { decide: WAITING, dispute: ANSWERED, review: DISPUTED };
const DATE_FOR = { decide: 'answerBy', dispute: 'disputeBy', review: 'reviewBy' };
const HOLDER = { decide: 'judge', dispute: 'disputer', review: 'reviewer' };
const STEPS = ['decide', 'dispute', 'review'];

describe('Inspector: what may be deployed', () => {
  test('a good case starts waiting, with exactly the terms given and no answer', async () => {
    const c = await makeCase();
    const s = c.w.state();
    assert.deepEqual(s.terms, c.terms);
    assert.equal(s.stage, WAITING);
    assert.equal(s.said, NONE);
    assert.equal((await isOpen(c)).answer, NONE);
  });
  test('any two of the three keys the same: refused', async () => {
    const k = roleId(bytes32());
    for (const over of [{ judge: k, disputer: k }, { judge: k, reviewer: k }, { disputer: k, reviewer: k }, { judge: k, disputer: k, reviewer: k }]) {
      assert.ok(await refused(() => makeCase(over), /three keys/), Object.keys(over).join('='));
    }
  });
  test('answerBy 0: refused', async () => {
    assert.ok(await refused(() => makeCase({ answerBy: 0n, disputeBy: T0, reviewBy: T0 + HOUR }), /answerBy must be set/));
  });
  test('disputeBy: an hour after answerBy is allowed, one second less is not, nor the same, nor earlier', async () => {
    const answerBy = T0 + HOUR;
    await makeCase({ answerBy, disputeBy: answerBy + HOUR });
    for (const d of [HOUR - 1n, 0n, -1n, -HOUR]) assert.ok(await refused(() => makeCase({ answerBy, disputeBy: answerBy + d, reviewBy: answerBy + DAY }), /disputeBy must be at least an hour after answerBy/), `${d}`);
  });
  test('reviewBy: an hour after disputeBy is allowed, one second less is not, nor the same, nor earlier', async () => {
    const answerBy = T0 + HOUR, disputeBy = answerBy + 2n * HOUR;
    await makeCase({ answerBy, disputeBy, reviewBy: disputeBy + HOUR });
    for (const d of [HOUR - 1n, 0n, -1n, -HOUR]) assert.ok(await refused(() => makeCase({ answerBy, disputeBy, reviewBy: disputeBy + d }), /reviewBy must be at least an hour after disputeBy/), `${d}`);
  });
  test('dates at the very top of the clock do not wrap round to a small number', async () => {
    const top = 2n ** 64n - 1n;
    assert.ok(await refused(() => makeCase({ answerBy: top, disputeBy: HOUR - 1n, reviewBy: 2n * HOUR })));
    assert.ok(await refused(() => makeCase({ answerBy: T0, disputeBy: top, reviewBy: HOUR - 1n })));
  });
  test('what the case is about changes with every one of the seven terms', () => {
    const { terms } = makeTerms();
    const seen = new Set([Buffer.from(aboutOf(terms)).toString('hex')]);
    assert.deepEqual(aboutOf({ ...terms }), aboutOf(terms));
    for (const k of Object.keys(terms)) seen.add(Buffer.from(aboutOf({ ...terms, [k]: typeof terms[k] === 'bigint' ? terms[k] + 1n : bytes32() })).toString('hex'));
    seen.add(Buffer.from(aboutOf({ ...terms, judge: terms.disputer, disputer: terms.judge })).toString('hex'));
    seen.add(Buffer.from(aboutOf({ ...terms, disputer: terms.reviewer, reviewer: terms.disputer })).toString('hex'));
    assert.equal(seen.size, 10);
  });
});

describe('Inspector: who may do what', () => {
  // every step, by every person, at every stage, long before any date
  for (const stage of [WAITING, ANSWERED, DISPUTED, REVIEWED]) {
    test(`stage ${['waiting', 'answered', 'disputed', 'reviewed'][stage]}: only the right person, only the right step`, async () => {
      const c = await atStage(stage);
      const people = { judge: c.judge, disputer: c.disputer, reviewer: c.reviewer, stranger: c.stranger };
      const before = cells(c.w);
      let allowed = 0;
      for (const step of STEPS) for (const [name, who] of Object.entries(people)) {
        const rightWho = HOLDER[step] === name, rightStage = STAGE_FOR[step] === stage;
        if (rightWho && rightStage) { await tryStep(c, who, step); allowed++; continue; }
        const why = !rightWho && !rightStage ? either(ONLY[step], WRONG_STAGE[step]) : rightWho ? WRONG_STAGE[step] : ONLY[step];
        assert.ok(await refused(() => tryStep(c, who, step), why), `${name} must not ${step}`);
      }
      assert.equal(allowed, stage === REVIEWED ? 0 : 1);
      assert.deepEqual(cells(c.w), before, 'trying changes nothing');
    });
  }
  test('knowing the public key code is not enough, and neither is an empty secret', async () => {
    for (const step of STEPS) {
      const c = await atStage(STAGE_FOR[step]);
      for (const secret of [c.terms[HOLDER[step]], ZERO]) assert.ok(await refused(() => tryStep(c, { secret }, step), ONLY[step]), step);
    }
  });
  test('the key holder of another case is a stranger here', async () => {
    const a = await makeCase(), b = await makeCase();
    assert.ok(await refused(() => decide(a, MET, b.judge), ONLY.decide));
  });
  test('the judge can answer met or notMet; the answer and the evidence code are public', async () => {
    for (const answer of [MET, NOTMET]) {
      const c = await makeCase();
      await decide(c, answer);
      const s = c.w.state();
      assert.equal(s.said, answer);
      assert.equal(s.stage, ANSWERED);
      assert.deepEqual(s.evidence, c.evidence);
      assert.deepEqual(s.terms, c.terms);
    }
  });
  test('an objection and a review leave the terms and the evidence code alone', async () => {
    const c = await atStage(REVIEWED);
    assert.deepEqual(c.w.state().terms, c.terms);
    assert.deepEqual(c.w.state().evidence, c.evidence);
  });
  test('the judge can\'t answer none, unproven or something that is no answer', async () => {
    const c = await makeCase();
    for (const a of [NONE, UNPROVEN]) assert.ok(await refused(() => decide(c, a), NOT_AN_ANSWER), NAME[a]);
    assert.ok(await refused(() => decide(c, 4)));
    assert.equal(c.w.state().stage, WAITING);
    await decide(c, MET);                       // and a refused try doesn't use up the one answer
  });
  test('the reviewer can\'t answer none, unproven or something that is no answer', async () => {
    const c = await atStage(DISPUTED);
    for (const a of [NONE, UNPROVEN]) assert.ok(await refused(() => review(c, a), NOT_AN_ANSWER), NAME[a]);
    assert.ok(await refused(() => review(c, 4)));
    assert.equal(c.w.state().stage, DISPUTED);
    await review(c, MET);
  });
});

describe('Inspector: everything once', () => {
  test('the judge answers twice: the second is refused, the same or the other way, at every later stage', async () => {
    for (const stage of [ANSWERED, DISPUTED, REVIEWED]) {
      const c = await atStage(stage);
      const before = cells(c.w);
      for (const a of [MET, NOTMET]) assert.ok(await refused(() => decide(c, a), WRONG_STAGE.decide), `stage ${stage}`);
      assert.deepEqual(cells(c.w), before);
    }
  });
  test('the disputer objects twice: refused, before and after the review', async () => {
    for (const stage of [DISPUTED, REVIEWED]) assert.ok(await refused(async () => dispute(await atStage(stage)), WRONG_STAGE.dispute));
  });
  test('the reviewer decides twice: refused, the same or the other way', async () => {
    const c = await atStage(REVIEWED);
    for (const a of [MET, NOTMET]) assert.ok(await refused(() => review(c, a), WRONG_STAGE.review));
    await isFinal(c, NOTMET);
  });
  test('wrong order: no objection before an answer, no review before an objection', async () => {
    const c = await makeCase();
    assert.ok(await refused(() => dispute(c), WRONG_STAGE.dispute));
    assert.ok(await refused(() => review(c, MET), WRONG_STAGE.review));
    await decide(c, MET);
    assert.ok(await refused(() => review(c, MET), WRONG_STAGE.review));
  });
});

describe('Inspector: every date to the second', () => {
  for (const step of STEPS) {
    const date = DATE_FOR[step];
    test(`${step}: one second before ${date} yes, exactly on it no, one after no`, async () => {
      const c = await atStage(STAGE_FOR[step]);
      const end = c.terms[date];
      for (const t of [end, end + 1n, end + DAY, end + 4000n * DAY]) {
        c.w.at(t);
        assert.ok(await refused(() => tryStep(c, c[HOLDER[step]], step), LATE[step]), `${t - end} s after`);
      }
      const d = await atStage(STAGE_FOR[step]);
      d.w.at(end - 1n);
      await d.w.call(d[HOLDER[step]], step, ...argsOf(d, step));
      assert.equal(d.w.state().stage, STAGE_FOR[step] + 1);
    });
    test(`${step}: built one second before ${date}, landing on it: the chain refuses it and nothing changes`, async () => {
      const c = await atStage(STAGE_FOR[step]);
      c.w.at(c.terms[date] - 1n);
      const [onTime, late] = [await tryStep(c, c[HOLDER[step]], step), await tryStep(c, c[HOLDER[step]], step)];
      const before = cells(c.w);
      c.w.at(c.terms[date]);
      assert.equal(c.w.land(late), false);
      assert.deepEqual(cells(c.w), before);
      c.w.at(c.terms[date] - 1n);
      assert.equal(c.w.land(onTime), true, 'the same step in time does land');
    });
  }
  test('the later steps may come after the earlier dates: objection after answerBy, review after disputeBy', async () => {
    const c = await makeCase();
    c.w.at(c.terms.answerBy - 1n); await decide(c, MET);
    c.w.at(c.terms.disputeBy - 1n); await dispute(c);
    c.w.at(c.terms.reviewBy - 1n);
    await isOpen(c);
    await review(c, NOTMET);
    await isFinal(c, NOTMET);
    c.w.at(c.terms.reviewBy); await isFinal(c, NOTMET, 'the reviewer was in time');
  });
  test('all three steps may happen in the same second', async () => {
    const c = await makeCase();
    await decide(c, NOTMET); await dispute(c); await review(c, MET);
    assert.equal(c.w.now, T0);
    await isFinal(c, MET);
  });
});

describe('Inspector: when an answer is final', () => {
  for (const s of STORIES) test(`${s.name}: ${NAME[s.answer]}, final to the second, and then for ever`, async () => {
    const c = await makeCase();
    await s.play(c);
    const t = c.terms, from = s.finalFrom(t);
    const times = [T0, ...[t.answerBy, t.disputeBy, t.reviewBy].flatMap((x) => [x - 1n, x, x + 1n]), t.reviewBy + 7n * DAY, t.reviewBy + 5000n * DAY];
    for (const at of times) {
      c.w.at(at);
      if (at >= from) { await isFinal(c, s.answer, `at ${at}`); continue; }
      const o = await isOpen(c, `at ${at}`);
      if (s.judged) assert.notEqual(o.answer, NONE, 'there is an answer, not a final one'); else assert.equal(o.answer, NONE);
    }
  });
  for (const s of STORIES) test(`${s.name}: once final, nobody can change it`, async () => {
    const c = await makeCase();
    await s.play(c);
    const from = s.finalFrom(c.terms);
    for (const at of [from, from + 1n, c.terms.disputeBy, c.terms.reviewBy, c.terms.reviewBy + 1000n * DAY].filter((x) => x >= from)) {
      c.w.at(at);
      for (const who of [c.judge, c.disputer, c.reviewer, c.stranger]) {
        for (const a of [MET, NOTMET]) {
          assert.ok(await refused(() => decide(c, a, who), either(ONLY.decide, WRONG_STAGE.decide, LATE.decide)));
          assert.ok(await refused(() => review(c, a, who), either(ONLY.review, WRONG_STAGE.review, LATE.review)));
        }
        assert.ok(await refused(() => dispute(c, who), either(ONLY.dispute, WRONG_STAGE.dispute, LATE.dispute)));
      }
      await isFinal(c, s.answer, `at ${at}`);
    }
  });
  test('an objection on the last second really stops the judge\'s answer from becoming final', async () => {
    const c = await makeCase();
    await decide(c, MET);
    c.w.at(c.terms.disputeBy - 1n); await dispute(c);
    for (const at of [c.terms.disputeBy, c.terms.disputeBy + 1n, c.terms.reviewBy - 1n]) { c.w.at(at); await isOpen(c); }
    c.w.at(c.terms.reviewBy); await isFinal(c, UNPROVEN);
  });
  test('asking changes nothing, and anybody may ask', async () => {
    const c = await atStage(ANSWERED);
    const before = cells(c.w);
    for (const who of [anyone, c.stranger, c.judge]) await c.w.call(who, 'outcome', c.about);
    assert.deepEqual(cells(c.w), before);
  });
  test('an id it doesn\'t know: all zero, at every stage and also after every date', async () => {
    const other = (await makeCase()).about;
    for (const s of STORIES) {
      const c = await makeCase();
      await s.play(c);
      for (const at of [T0, c.terms.answerBy, c.terms.disputeBy, c.terms.reviewBy, c.terms.reviewBy + 9n * DAY]) {
        c.w.at(at);
        const nearly = Uint8Array.from(c.about); nearly[31] ^= 1;
        for (const id of [ZERO, bytes32(), other, nearly, c.terms.rules]) assert.deepEqual(await outcome(c, id), { about: ZERO, answer: NONE, who: ZERO, final: false, endsBy: 0n });
      }
    }
  });
});

describe('Inspector: two at once', () => {
  const race = async (c, a, b) => {
    const x = await c.w.build(...a), y = await c.w.build(...b);
    assert.equal(c.w.land(x), true); const after = cells(c.w);
    assert.equal(c.w.land(y), false); assert.deepEqual(cells(c.w), after, 'the second changes nothing');
  };
  test('two answers of the judge in one block: the first counts', async () => {
    for (const [a, b] of [[MET, NOTMET], [NOTMET, MET], [MET, MET]]) {
      const c = await makeCase();
      await race(c, [c.judge, 'decide', a, bytes32()], [c.judge, 'decide', b, bytes32()]);
      assert.equal(c.w.state().said, a);
    }
  });
  test('two objections in one block: one counts', async () => {
    const c = await atStage(ANSWERED);
    await race(c, [c.disputer, 'dispute'], [c.disputer, 'dispute']);
    assert.equal(c.w.state().stage, DISPUTED);
  });
  test('two reviews in one block: the first counts', async () => {
    for (const [a, b] of [[MET, NOTMET], [NOTMET, MET], [NOTMET, NOTMET]]) {
      const c = await atStage(DISPUTED);
      await race(c, [c.reviewer, 'review', a], [c.reviewer, 'review', b]);
      await isFinal(c, a);
    }
  });
  test('the same transaction twice: applied once', async () => {
    const c = await makeCase();
    const x = await c.w.build(c.judge, 'decide', MET, c.evidence);
    assert.equal(c.w.land(x), true);
    assert.equal(c.w.land(x), false);
  });
  test('many separate cases answered, objected to and reviewed in one block each: none gets in another\'s way', async () => {
    const first = await makeCase(), cases = [first];
    for (let i = 1; i < 6; i++) cases.push(await makeCase({}, { calls: [cases[i - 1].w] }));   // one shared clock
    const say = (i) => (i % 2 ? MET : NOTMET);
    for (const [who, step, args] of [['judge', 'decide', (c, i) => [say(i), c.evidence]], ['disputer', 'dispute', () => []], ['reviewer', 'review', (c, i) => [say(i + 1)]]]) {
      const txs = [];
      for (const [i, c] of cases.entries()) txs.push(await c.w.build(c[who], step, ...args(c, i)));
      for (const i of [3, 0, 5, 1, 4, 2]) assert.equal(cases[i].w.land(txs[i]), true, `${step} in case ${i}`);
    }
    for (const [i, c] of cases.entries()) await isFinal(c, say(i + 1));
  });
  test('two deployments with the very same terms are still two cases', async () => {
    const a = await makeCase(), b = await makeCase({}, { from: a, calls: [a.w] });
    assert.deepEqual(a.about, b.about);
    const x = await a.w.build(a.judge, 'decide', MET, a.evidence), y = await b.w.build(b.judge, 'decide', NOTMET, b.evidence);
    assert.equal(a.w.land(x), true); assert.equal(b.w.land(y), true);
    a.w.at(a.terms.disputeBy);
    await isFinal(a, MET); await isFinal(b, NOTMET);
  });
});

describe('Inspector: first states its constructor would refuse, planted', () => {
  // [what, the term planted, its value]
  const bad = [
    ['the judge is also the disputer', (t) => ['disputer', t.judge]],
    ['the judge is also the reviewer', (t) => ['reviewer', t.judge]],
    ['the disputer is also the reviewer', (t) => ['reviewer', t.disputer]],
    ['one second to object', (t) => ['disputeBy', t.answerBy + 1n]],
    ['no time to object at all', (t) => ['disputeBy', t.answerBy - HOUR]],
    ['one second to review', (t) => ['reviewBy', t.disputeBy + 1n]],
    ['reviewBy before answerBy', (t) => ['reviewBy', t.answerBy - HOUR]],
    ['no answerBy', () => ['answerBy', 0n]],
  ];
  for (const [what, change] of bad) test(`${what}: it never gives out an answer about such terms`, async () => {
    const c = await makeCase();
    const [k, v] = change(c.terms);
    plant(c.w, [[c.terms[k], v]]);
    c.terms = { ...c.terms, [k]: v }; c.about = aboutOf(c.terms);
    assert.deepEqual(c.w.state().terms, c.terms, 'planted as meant');
    const why = /three keys|answerBy must be set|at least an hour after/;
    for (const at of [T0, T0 + 30n * DAY]) { c.w.at(at); assert.ok(await refused(() => outcome(c), why)); }
  });

  test('a stage and an answer that can\'t go together never come out as met or notMet', async () => {
    const base = makeTerms();
    const [a, b, d] = [await makeCase({}, { from: base }), await makeCase({}, { from: base }), await makeCase({}, { from: base })];
    b.evidence = d.evidence = a.evidence;
    await decide(a, MET); await decide(b, NOTMET); await decide(d, MET); await dispute(d);
    const said = cellThatDiffers(a.w, b.w), stage = cellThatDiffers(a.w, d.w);
    for (const [st, sa] of [[WAITING, MET], [WAITING, NOTMET], [WAITING, UNPROVEN], [ANSWERED, NONE], [ANSWERED, UNPROVEN], [DISPUTED, NONE], [DISPUTED, UNPROVEN], [REVIEWED, NONE], [REVIEWED, UNPROVEN]]) {
      const c = await makeCase();
      plantCells(c.w, [[stage, BigInt(st)], [said, BigInt(sa)]]);
      assert.equal(c.w.state().stage, st); assert.equal(c.w.state().said, sa);
      for (const at of [T0, c.terms.answerBy, c.terms.disputeBy, c.terms.reviewBy]) {
        c.w.at(at);
        let o; try { o = await outcome(c); } catch (e) { assert.match(e.message, /failed assert/); continue; }
        assert.ok(!(o.final && (o.answer === MET || o.answer === NOTMET)), `stage ${st}, said ${sa} came out as final ${NAME[o.answer]}`);
      }
    }
  });
});

describe('Inspector: known limits, shown happening', () => {
  test('known limit: the judge lies, the disputer sleeps, and the lie becomes final', async () => {
    const c = await makeCase();
    await decide(c, MET);                                  // suppose the truth was notMet: nothing here can tell
    c.w.at(c.terms.disputeBy);
    await isFinal(c, MET);
  });
  test('known limit: one person with three keys plays all three parts', async () => {
    const [a, b, d] = [person(), person(), person()];      // all in one drawer
    const c = await makeCase({ judge: roleId(a.secret), disputer: roleId(b.secret), reviewer: roleId(d.secret) });
    await decide(c, NOTMET, a); await dispute(c, b); await review(c, MET, d);
    await isFinal(c, MET);
  });
  test('known limit: only the disputer can object, the side that loses has nobody', async () => {
    const c = await makeCase();
    await decide(c, NOTMET);
    for (const who of [c.judge, c.reviewer, c.stranger]) assert.ok(await refused(() => dispute(c, who), ONLY.dispute));
    c.w.at(c.terms.disputeBy);
    await isFinal(c, NOTMET);
  });
  test('known limit: an objection held up on the network until disputeBy counts as none', async () => {
    const c = await makeCase();
    await decide(c, MET);
    const tx = await c.w.build(c.disputer, 'dispute');
    c.w.at(c.terms.disputeBy);
    assert.equal(c.w.land(tx), false);
    await isFinal(c, MET);
  });
});
