// Shared by both test files. Written from DESIGN.md and INTERFACE.md only.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as rt from '@midnight-ntwrk/compact-runtime';
import { makeWorld, loadBuild, bytes32, hex } from './sim.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const INSPECTOR_BUILD = path.resolve(ROOT, process.env.INSPECTOR_BUILD || 'managed/inspector-keys');
export const PAYOUT_BUILD = path.resolve(ROOT, process.env.PAYOUT_BUILD || 'managed/payout');
export const inspector = await loadBuild(INSPECTOR_BUILD);
export const payout = await loadBuild(PAYOUT_BUILD);
export const { roleId, aboutOf } = inspector.pureCircuits;

export const T0 = 1_900_000_000n;
export const MIN = 60n, HOUR = 3600n, DAY = 86400n;
export const ZERO = new Uint8Array(32);
export const NONE = 0, MET = 1, NOTMET = 2, UNPROVEN = 3;
export const WAITING = 0, ANSWERED = 1, DISPUTED = 2, REVIEWED = 3;            // Inspector's stage
export const POT = { waiting: 0, funded: 1, paid: 2, refunded: 3 };            // Payout's state
export const NAME = ['none', 'met', 'notMet', 'unproven'];

export const witnesses = { secret: (ctx) => [ctx.privateState, ctx.privateState.secret] };
export const person = () => ({ secret: bytes32() });
export const anyone = {};

/** Terms with three fresh keys, and the people who hold them. Dates: +2 h, +1.5 h, +2 h. */
export function makeTerms(over = {}) {
  const judge = person(), disputer = person(), reviewer = person(), stranger = person();
  const answerBy = over.answerBy ?? T0 + 2n * HOUR;
  const disputeBy = over.disputeBy ?? answerBy + 90n * MIN;
  const reviewBy = over.reviewBy ?? disputeBy + 2n * HOUR;
  const terms = {
    rules: bytes32(), judge: roleId(judge.secret), disputer: roleId(disputer.secret), reviewer: roleId(reviewer.secret),
    ...over, answerBy, disputeBy, reviewBy,
  };
  return { terms, judge, disputer, reviewer, stranger };
}

/** One case on its own simulated chain (or, with `calls`, on the clock of an earlier one). */
export async function makeCase(over = {}, { calls = [], from } = {}) {
  const p = from ?? makeTerms(over);
  const w = await makeWorld({ build: INSPECTOR_BUILD, witnesses, args: [p.terms], calls, time: T0 });
  return { ...p, w, about: aboutOf(p.terms), evidence: bytes32() };
}
export const outcome = async (c, id = c.about) => (await c.w.build(anyone, 'outcome', id)).result;

export const decide = (c, answer, who = c.judge) => c.w.call(who, 'decide', answer, c.evidence);
export const dispute = (c, who = c.disputer) => c.w.call(who, 'dispute');
export const review = (c, answer, who = c.reviewer) => c.w.call(who, 'review', answer);

export const AMOUNT = 25_000_000n;
/** A pot behind case `c`. Any constructor argument can be overridden. */
export async function makePot(c, over = {}) {
  const a = {
    judge: { bytes: c.w.self }, caseId: c.about, about: c.about, amount: AMOUNT,
    beneficiary: { bytes: bytes32() }, sponsor: { bytes: bytes32() }, backstopAt: c.terms.reviewBy + 8n * DAY, ...over,
  };
  const w = await makeWorld({
    build: PAYOUT_BUILD, witnesses: {}, calls: over.calls ?? [c.w],
    args: [a.judge, a.caseId, a.about, a.amount, a.beneficiary, a.sponsor, a.backstopAt],
  });
  return { ...a, w, toBeneficiary: hex(a.beneficiary.bytes), toSponsor: hex(a.sponsor.bytes) };
}

/**
 * Every way a case can go, by the design's table. `play` brings a fresh case there without passing its last date;
 * `finalFrom` is when the answer becomes final, `answer` what it then is, `by` whose answer it is.
 */
export const STORIES = [
  { name: 'the judge never shows up', play: async () => {}, answer: UNPROVEN, finalFrom: (t) => t.answerBy, by: null },
  ...[MET, NOTMET].flatMap((j) => [
    { name: `judge ${NAME[j]}, nobody objects`, play: (c) => decide(c, j), answer: j, finalFrom: (t) => t.disputeBy, by: 'judge', judged: j },
    { name: `judge ${NAME[j]}, objection, the reviewer never shows up`, play: async (c) => { await decide(c, j); await dispute(c); }, answer: UNPROVEN, finalFrom: (t) => t.reviewBy, by: null, judged: j, disputed: true },
    ...[MET, NOTMET].map((r) => ({
      name: `judge ${NAME[j]}, objection, reviewer ${NAME[r]}`,
      play: async (c) => { await decide(c, j); await dispute(c); await review(c, r); }, answer: r, finalFrom: () => T0, by: 'reviewer', judged: j, disputed: true, reviewed: true,
    })),
  ]),
];

// ---------- planted first states ----------
// The chain takes whatever first state a deployment carries, so a case or a pot can start in one its constructor would
// refuse. sim.mjs has no door for that; its world does keep its state behind `_sim`, and a state is a tree of cells whose
// contents can be swapped without knowing the contract's code.
const treeOf = (w) => { const s = w._sim.getState(); return s.state ?? s; };
const same = (a, b) => Buffer.from(a).equals(Buffer.from(b));
const trim = (u) => { let n = u.length; while (n > 0 && u[n - 1] === 0) n--; return u.slice(0, n); };
const atomOf = (v) => {
  if (typeof v !== 'bigint') return trim(v);
  const out = []; for (let x = v; x > 0n; x >>= 8n) out.push(Number(x & 255n));
  return Uint8Array.from(out);
};
const walk = (node, f) => {
  if (node.type() === 'array') return node.asArray().reduce((arr, x) => arr.arrayPush(walk(x, f)), rt.StateValue.newArray());
  if (node.type() === 'cell') { const c = node.asCell(); return rt.StateValue.newCell({ value: f(c.value.map((x) => new Uint8Array(x))), alignment: c.alignment }); }
  return node;
};
/** Give `w` a first state in which each `from` (a value found exactly once) is `to`. Values: bytes or bigint. */
export function plant(w, swaps) {
  const seen = swaps.map(() => 0);
  const next = walk(treeOf(w), (atoms) => atoms.map((x) => {
    const i = swaps.findIndex(([from]) => same(trim(x), atomOf(from)));
    if (i < 0) return x;
    seen[i]++;
    return atomOf(swaps[i][1]);
  }));
  seen.forEach((n, i) => { if (n !== 1) throw new TypeError(`plant: value ${i} was found ${n} times, needs exactly 1`); });
  w._sim.setState(new rt.ChargedState(next));
}
/** Every cell of a world's state, in order, as hex. */
export const cells = (w) => { const out = []; walk(treeOf(w), (a) => { out.push(a.map(hex).join('|')); return a; }); return out; };
/** Which single cell differs between two worlds with the same terms. */
export function cellThatDiffers(a, b) {
  const x = cells(a), y = cells(b), d = x.map((_, i) => i).filter((i) => x[i] !== y[i]);
  if (d.length !== 1) throw new TypeError(`expected one differing cell, found ${d.length}`);
  return d[0];
}
/** Set whole one-value cells by their index: [[index, bigint], ...]. */
export function plantCells(w, sets) {
  let n = -1;
  w._sim.setState(new rt.ChargedState(walk(treeOf(w), (atoms) => { n++; const s = sets.find(([i]) => i === n); return s ? [atomOf(s[1])] : atoms; })));
}
/** Copy the public state of one world into another deployment of the same contract. */
export const plantStateOf = (from, to) => to._sim.setState(from._sim.getState());
