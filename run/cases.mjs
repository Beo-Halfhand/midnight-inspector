// Every ending of the design, on the real ledger library, with real proofs made by the local proof server. No network, no
// wallet, test tokens only this local ledger knows. Fee balancing is off, and the library doesn't check contract proofs.
import { Chain, share, times, NATIVE } from './ledger.mjs'; import { randomBytes } from 'node:crypto'; import assert from 'node:assert/strict';
const b32 = () => new Uint8Array(randomBytes(32)), hex = (u) => Buffer.from(u).toString('hex'), H = 3600, DAY = 86400, say = (...x) => console.log(...x);
const ch = new Chain(), P = (await import('../managed/inspector-keys/contract/index.js')).pureCircuits, W = { secret: ({ privateState: p }) => [p, p.sk] };
const A = { none: 0, met: 1, notMet: 2, unproven: 3 }, T0 = ch.now, AMOUNT = 50_000_000n; let bad = 0;
const check = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) bad++; say(ok ? 'ok  ' : 'BAD ', what, ok ? '' : `got ${JSON.stringify(got)}`); };
async function deal(name) {
  const who = { judge: { sk: b32() }, disputer: { sk: b32() }, reviewer: { sk: b32() } }, id = (r) => P.roleId(who[r].sk);
  const terms = { rules: b32(), judge: id('judge'), disputer: id('disputer'), reviewer: id('reviewer'), answerBy: BigInt(T0 + H), disputeBy: BigInt(T0 + 2 * H), reviewBy: BigInt(T0 + 3 * H) };
  const i = await ch.deploy('inspector-keys', W, terms), d = { name, who, terms, i, about: P.aboutOf(terms), to: { bytes: b32() }, back: { bytes: b32() } };
  d.p = await pot(d); return d;
}
const pot = (d) => ch.deploy('payout-keys', {}, { bytes: d.i.self }, d.about, d.about, AMOUNT, d.to, d.back, BigInt(T0 + 3 * H + 7 * DAY));
const go = async (a, who, c, args = [], o = {}, base) => { let t; try { t = await ch.build(a, who, c, args, o); } catch (e) { return String(e?.message ?? e).replace('failed assert: ', ''); } const r = ch.land(t.tx, base); return r.ok ? 'landed' : `ledger: ${r.why.slice(0, 70)}`; };
const fund = (d, p = d.p) => go(p.address, {}, 'fund', [], { coin: ch.testNight(AMOUNT) });
const out = (to) => ({ out: { value: AMOUNT, owner: hex(to.bytes), type: NATIVE } });
const holds = (p) => [...ch.state.index(p.address).balance].reduce((s, [, v]) => s + v, 0n).toString();
const paidTo = (to) => [...ch.state.utxo.filter(hex(to.bytes))].reduce((s, u) => s + u.value, 0n).toString();
const names = ['met', 'notMet', 'flipped', 'reviewer silent', 'judge silent', 'nobody collects'], D = {};
for (const n of names) D[n] = await deal(n);
say('deploy', 'inspector', D.met.i.size, '· payout', D.met.p.size);
for (const n of names) check(`${n}: fund`, await fund(D[n]), 'landed');
{ const short = ch.testNight(AMOUNT - 1n), d2 = await pot(D.met); check('fund with one unit too little', (await go(d2.address, {}, 'fund', [], { coin: short })).startsWith('ledger: partialSuccess: total supply'), true); check('and the pot has nothing', holds(d2), '0'); }
check('fund a second time', await fund(D.met), 'this pot has had its money');
const answer = { met: A.met, notMet: A.notMet, flipped: A.met, 'reviewer silent': A.met, 'nobody collects': A.met };
{ // the surprise from the first compile checks: five answers proven on one state, landed in one block
  const txs = []; for (const n in answer) txs.push(await ch.build(D[n].i.address, D[n].who.judge, 'decide', [answer[n], b32()]));
  const base = ch.state; check('five cases answered in one block', txs.map((t) => ch.land(t.tx, base)).map((r) => (r.ok ? 'landed' : r.why)), Array(5).fill('landed')); say('     one answer', share(txs[0].tx)); }
check('release inside the dispute window', await go(D.met.p.address, {}, 'release', [], out(D.met.to)), 'the answer is not final');
for (const n of ['flipped', 'reviewer silent']) check(`${n}: dispute`, await go(D[n].i.address, D[n].who.disputer, 'dispute'), 'landed');
check('flipped: review', await go(D.flipped.i.address, D.flipped.who.reviewer, 'review', [A.notMet]), 'landed');
check('flipped: refund at once', await go(D.flipped.p.address, {}, 'refund', [], out(D.flipped.back)), 'landed');
ch.now = T0 + H; check('judge silent: a late answer', await go(D['judge silent'].i.address, D['judge silent'].who.judge, 'decide', [A.met, b32()]), 'too late to answer');
check('judge silent: refund', await go(D['judge silent'].p.address, {}, 'refund', [], out(D['judge silent'].back)), 'landed');
ch.now = T0 + 2 * H - 1; check('one second too early', await go(D.met.p.address, {}, 'release', [], out(D.met.to)), 'the answer is not final');
ch.now = T0 + 2 * H; check('pay somebody else', (await go(D.met.p.address, {}, 'release', [], out(D.met.back))).slice(0, 33), 'ledger: claimed_unshielded_spends');
check('pay less than the pot', (await go(D.met.p.address, {}, 'release', [], { out: { ...out(D.met.to).out, value: AMOUNT - 1n } })).slice(0, 33), 'ledger: claimed_unshielded_spends');
{ const two = [await ch.build(D.met.p.address, {}, 'release', [], out(D.met.to)), await ch.build(D.met.p.address, {}, 'release', [], out(D.met.to))], base = ch.state;
  check('two releases in one block: one lands', two.map((t) => ch.land(t.tx, base).ok), [true, false]); say('     one release', share(two[0].tx)); }
check('met: a third release', await go(D.met.p.address, {}, 'release', [], out(D.met.to)), 'there is no money in this pot');
check('notMet: release', await go(D.notMet.p.address, {}, 'release', [], out(D.notMet.to)), 'the answer is not met');
check('notMet: refund', await go(D.notMet.p.address, {}, 'refund', [], out(D.notMet.back)), 'landed');
check('reviewer silent: before reviewBy', await go(D['reviewer silent'].p.address, {}, 'refund', [], out(D['reviewer silent'].back)), 'the answer is not final');
ch.now = T0 + 3 * H; check('reviewer silent: refund', await go(D['reviewer silent'].p.address, {}, 'refund', [], out(D['reviewer silent'].back)), 'landed');
ch.now = T0 + 3 * H + 7 * DAY - 1; const n = D['nobody collects']; check('backstop one second early', await go(n.p.address, {}, 'backstop', [], out(n.back)), 'backstopAt has not come yet');
ch.now += 1; { const two = [await ch.build(n.p.address, {}, 'backstop', [], out(n.back)), await ch.build(n.p.address, {}, 'release', [], out(n.to))], base = ch.state;
  check('backstop and release in one block: one lands', two.map((t) => ch.land(t.tx, base).ok), [true, false]); }
check('every pot is empty', names.map((x) => holds(D[x].p)), Array(6).fill('0'));
check('beneficiaries got', names.map((x) => paidTo(D[x].to)), ['50000000', '0', '0', '0', '0', '0']);
check('sponsors got', names.map((x) => paidTo(D[x].back)), ['0', ...Array(5).fill('50000000')]);
const by = {}; for (const [k, t] of times) (by[k.split('/')[1]] ??= []).push(t); say('proof ms, median (count):', Object.entries(by).map(([k, v]) => `${k} ${v.sort((a, b) => a - b)[v.length >> 1]} (${v.length})`).join(' · '));
say(bad ? `${bad} BAD` : 'all as designed'); process.exitCode = bad ? 1 : 0;
