// The run itself. Started by run.mjs, which first makes sure that no other runner is at work.
import { createHash } from 'node:crypto'; import { loadavg } from 'node:os'; import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { openWallet, balancesLine, fmtDust, nightCoins, nightOf, registeredCount, ROOT, DUST_UNIT } from './wallet.mjs'; import { CLOCK, LABEL, SANDBOX } from './net.mjs';
import { BUILDS, chainNow, closeChain, contractAt, deployOf, facts, fault, hex, latest, look, mods, seen, sender, sleep, unhex, wipeProof } from './chain.mjs';
import { ANSWER, CASES, DAY, H, LATE, POT, STAGE, next } from './story.mjs'; import { Journal } from './journal.mjs'; import { codeOf, secretOf, winner } from './people.mjs'; import { checkBeforeFunding, plain } from './lib/check.mjs';
if (process.env.LIVE !== '1') throw new Error('this sends transactions: set LIVE=1');
const POTS = 10_000_000n;   // 10 tNIGHT in each pot
const J = new Journal(`${ROOT}state/journal.jsonl`), log = (m) => void (beat = process.uptime()) || console.log(`[${new Date().toISOString().slice(11, 19)}Z] ${plain(m)}`), P = mods.inspector.pureCircuits, names = Object.keys(CASES);
const trouble = (n, why) => { if (J.landed('fund', n)) return new Error(`${n}: ${why}, but its money is in, so it is not given up`); J.add({ is: 'parked', case: n, why }); log(`${n}: PARKED, the other cases go on: ${why}`); return Object.assign(new Error(why), { parked: true }); }, parked = (n) => J.lines.some((l) => l.is === 'parked' && l.case === n);   // only before money went in
const stop = (why) => { J.add({ is: 'STOP', why }); log(`STOPPED: ${why}`); throw Object.assign(new Error(why), { final: true }); };
const code = (text, who) => new Uint8Array(createHash('sha256').update(text).update(secretOf(who)).digest());   // the text plus a random part
const big = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? unhex(v) : BigInt(v)]));
let w = null, S = null; const open = async () => { if (!w) { w = await openWallet((m) => console.log(plain(m))); S = await sender(w, J, log); } return S; }, close = async () => { if (w) { const x = w; w = S = null; await x.close(); } };

async function settle() {   // what became of everything that was sent and not written off yet
  for (const o of J.open()) { const { now, tx: s } = await look(o.id);
    if (s) { J.add({ is: 'landed', ok: s.status === 'SUCCESS', step: o.step, case: o.case, id: o.id, ...s }); log(`${o.case} · ${o.step}: ${s.status} in block ${s.block} · fee ${fmtDust(s.fee ?? 0)} DUST · ${s.bytes} bytes`); if (o.step.startsWith('forged')) stop(`THE NODE TOOK A FORGED ANSWER (${o.step}, ${s.status}, block ${s.block})`); }
    else if (now > o.dies + 120) { await sleep(SANDBOX ? 3000 : 15000); const again = await look(o.id); if (again.tx || again.now <= o.dies + 120) return false; J.add({ is: 'gone', step: o.step, case: o.case, id: o.id }); log(`${o.case} · ${o.step}: never landed, and can't any more`); }
    else return false; }
  return true; }
const pair = (n) => ({ i: J.deployed('deploy Inspector', n), p: J.deployed('deploy Payout', n) });
const agreedOf = ({ i, p }) => ({ terms: big(i.terms), amount: BigInt(p.amount), beneficiary: { bytes: unhex(p.winner) }, sponsor: { bytes: unhex(p.sponsor) }, backstopAt: BigInt(p.backstopAt) });
async function check(n) {
  const x = pair(n), pot = await contractAt(x.p.address), inspector = await contractAt(x.i.address); if (!pot || !inspector) throw new Error(`${n}: the indexer doesn't show both contracts yet`);
  const a = { pot, inspector, potDeploy: await deployOf(x.p.id, x.p.address), inspectorDeploy: await deployOf(x.i.id, x.i.address), potAddress: x.p.address, inspectorAddress: x.i.address, builds: BUILDS, agreed: agreedOf(x), now: latest((await chainNow()).now) }, bad = await checkBeforeFunding(a);
  if (hex(pot.serialize()) !== x.p.state) bad.push('the pot is not as it was made'); if (hex(inspector.serialize()) !== x.i.state) bad.push('Inspector is not as it was made');
  const control = await checkBeforeFunding({ ...a, agreed: { ...a.agreed, amount: a.agreed.amount + 1n } }); if (control.length !== bad.length + 1) bad.push('the checker did not notice a wrong amount');   // it has to be able to say no
  return bad; }
const TRIES = 3, OUT = ['release', 'refund'], NEED = { 'deploy Inspector': 8, 'deploy Payout': 7 };
// A case that has to wait for something (DUST, a quieter machine, a pause after a failure) steps aside, so the others are served
const aside = {}, toldAt = {}, setAside = (n, s) => { aside[n] = Date.now() + (SANDBOX ? Math.min(s, 10) : s) * 1000; }, isAside = (n) => (aside[n] ?? 0) > Date.now(), notNow = (n, why) => { setAside(n, 30); if ((toldAt[n + why.slice(0, 12)] ??= 0) < Date.now() - 300000) { toldAt[n + why.slice(0, 12)] = Date.now(); log(`${n}: ${why}: waiting, the others go on`); } return Object.assign(new Error(why), { later: true }); };
async function ready(step, n, slack = Infinity) {
  const tried = J.tries(step, n); if (tried >= TRIES && !OUT.includes(step)) { if (step.startsWith('forged')) stop(`${step}: ${TRIES} tries and no clear answer from the node`); throw trouble(n, `${step}: ${TRIES} tries and it isn't done`); }
  if (loadavg()[1] >= 60 && slack > 1200) throw notNow(n, `this machine is busy (load ${loadavg()[1].toFixed(0)})`);
  const s = await open(), need = BigInt(Math.round((NEED[step] ?? 2) * 1000)) * (DUST_UNIT / 1000n);
const has = await s.dust(); if (has < need && slack > 600) { if (SANDBOX) jump(60); throw notNow(n, `${step} wants ${fmtDust(need)} DUST to be safe, there is ${fmtDust(has)}`); } return s; }
async function deployInspector(n) {
  const s = await ready('deploy Inspector', n), { now } = await chainNow(true), terms = { rules: hex(code(`Inspector 0.1, first run, case "${n}"`, `${n}.salt`)), judge: hex(codeOf(`${n}.judge`)), disputer: hex(codeOf(`${n}.disputer`)), reviewer: hex(codeOf(`${n}.reviewer`)), answerBy: now + H, disputeBy: now + 2 * H, reviewBy: now + 3 * H };
  const d = await s.deploy('inspector', [big(terms)]); log(`${n} · deploy Inspector at ${d.address}`); await s.send({ step: 'deploy Inspector', case: n, address: d.address, state: d.state, terms }, d.unproven, d.sources); }
async function deployPayout(n) {
  const s = await ready('deploy Payout', n), { i } = pair(n), about = P.aboutOf(big(i.terms)), o = { amount: String(POTS), winner: winner(n), sponsor: String(w.ks.getAddress()), backstopAt: i.terms.reviewBy + 7 * DAY + H };
  const d = await s.deploy('payout', [{ bytes: unhex(i.address) }, about, about, POTS, { bytes: unhex(o.winner) }, { bytes: unhex(o.sponsor) }, BigInt(o.backstopAt)]); log(`${n} · deploy Payout at ${d.address}`); await s.send({ step: 'deploy Payout', case: n, address: d.address, state: d.state, ...o }, d.unproven, d.sources); }
/** The node's word for "this proof is wrong": code 115, in its log "failed to verify proof: Invalid proof" (rehearsal, 12-23). Any
 * other refusal proves nothing about proofs. */
const PROOF_NO = /Custom error: 115\b/;
async function forge(step) {
  const n = first(), { i } = pair(n); if ((await chainNow()).now >= i.terms.answerBy - LATE) throw trouble(n, 'the forgeries took until the time to answer was over');
  const s = await ready(step, n), soft = SANDBOX && process.env.FORGE_HONEST === '1', stranger = step === 'forged by a stranger' && !soft, c = await s.call('inspector', i.address, 'decide', [1, code('forged', `${n}.salt`)], { sk: secretOf(stranger ? `${n}.stranger` : `${n}.judge`) }, stranger);
  const r = await s.send({ step, case: n }, c.unproven, c.sources, stranger || soft ? undefined : wipeProof);   // soft: rehearsal of the worst case, the node takes it
  if (r.took) { J.add({ is: 'STOP', taken: step, id: r.id, why: `THE NODE TOOK A FORGED ANSWER (${step})` }); log(`${step}: THE NODE TOOK IT INTO ITS QUEUE. Everything stops`); if (fault('after taken')) process.exit(98); if (fault('blind after taken')) throw new Error('the indexer fails, on order'); for (let k = 0; k < 24; k++) { if (await seen(r.id)) break; await sleep(5000); } const f = await facts(i.address, pair(n).p.address), t = await seen(r.id); stop(`THE NODE TOOK A FORGED ANSWER (${step}). On the chain: ${t ? `${t.status} in block ${t.block}` : 'not seen after 2 minutes'}, case "${STAGE[f.stage]}"`); }
  if (r.took === false) { if (!PROOF_NO.test(r.why)) log(`${step}: refused, but for another reason, so it proves nothing: ${r.why}`); else { J.add({ is: 'forged, refused', step, why: r.why, id: r.id }); log(`${step}: refused by the node, as it should be: ${r.why}`); } } }
const first = () => names.find((n) => pair(n).i && pair(n).p && !parked(n));
const FORGED = ['forged by a stranger', 'forged by wiping a proof'], refusedOk = (s) => J.lines.some((l) => l.is === 'forged, refused' && l.step === s);
async function act(n, a, f, t, now) {
  const slack = ({ fund: t.answerBy, decide: t.answerBy, dispute: t.disputeBy, review: t.reviewBy }[a.do] ?? Infinity) - now, x = pair(n);
  if (a.do === 'fund') { if (n === 'flipped' && fault('oversleep')) { jump(H); await sleep(8000); return; } const bad = await check(n); if (bad.length) throw trouble(n, `the checker says no: ${bad.join(' | ')}`); log(`${n} · checker: nothing wrong with this pair, and it notices a wrong amount`); }
  const s = await ready(a.do, n, slack), who = { decide: 'judge', dispute: 'disputer', review: 'reviewer' }[a.do], onPot = !who;
  const c = await s.call(onPot ? 'payout' : 'inspector', onPot ? x.p.address : x.i.address, a.do, a.do === 'decide' ? [a.answer, code(`evidence for ${n}`, `${n}.salt`)] : a.do === 'review' ? [a.answer] : [], who ? { sk: secretOf(`${n}.${who}`) } : {});
  log(`${n} · ${a.do}${a.answer ? ` "${ANSWER[a.answer]}"` : ''} (${STAGE[f.stage]}, pot ${POT[f.state]})`); await s.send({ step: a.do, case: n, contracts: c.calls.length }, c.unproven, c.sources); }
const served = {}; let turn = 0, unsettled = 0, k0 = 0; const jump = (by) => { writeFileSync(CLOCK + '.new', `${Number(readFileSync(CLOCK, 'utf8')) + by}\n`); renameSync(CLOCK + '.new', CLOCK); };   // rehearsal only
async function wait(until) {
  await close(); let { now } = await chainNow(); log(`nothing to do until ${new Date(until * 1000).toISOString().slice(11, 19)}Z (${Math.ceil((until - now) / 60)} min)`);
  if (SANDBOX && until - now > 20) jump(until - now);
  for (let k = 1; now < until; k++) { await sleep(Math.min(30000, Math.max(3000, (until - now) * 1000))); now = (await chainNow()).now; beat = process.uptime(); if (k % 20 === 0) log(`still waiting, ${Math.ceil((until - now) / 60)} min to go`); } }

/** Reads one case. If only this one can't be read, it goes to the back of the row too */
const look1 = async (n, x) => { try { if (fault(`blind ${n}`, true)) throw new Error(`${n} can't be read, on order`); return await facts(x.i.address, x.p.address); } catch (e) { served[n] = ++turn; setAside(n, 60); throw e; } };
/** One step. true = everything is done. */
async function step() {
  if (!(await settle())) { if (SANDBOX && ++unsettled > 8) { jump(300); unsettled = 0; } await sleep(4000); return false; } unsettled = 0;
  if (!J.landed('register for DUST', 'wallet') && !names.some((n) => J.deployed('deploy Inspector', n))) { const s = await open(), st = await w.latest(), total = nightOf(st); if (total < POTS * 3n) { if (k0++ % 20 === 0) log(`the wallet holds ${balancesLine(st)}: waiting for tNIGHT from the faucet`); await sleep(30000); return false; }
    if (registeredCount(st) < nightCoins(st).length) { if (J.tries('register for DUST', 'wallet') >= 3) stop('registering for DUST failed 3 times'); log(`registering for DUST: ${balancesLine(st)}`); await s.register(); return false; } }
  const { now } = await chainNow(), later = []; let soon = false; const done = [], pause = (n, s) => Math.min(300, 60 * Math.max(1, J.tries(s, n)));   // money on its way out is never given up, only tried more slowly
  // whoever has waited longest goes first, so no trouble in one case, of whatever kind, can keep the others from their money
  const built = names.filter((n) => pair(n).i && pair(n).p).sort((a, b) => (served[a] ?? 0) - (served[b] ?? 0)), mayPay = FORGED.every(refusedOk);
  if (mayPay) for (const n of built) { if (isAside(n)) { soon = true; continue; } const x = pair(n), f = await look1(n, x), gave = (s) => J.tries(s, n) >= TRIES, plan = { judge: gave('decide') ? 0 : CASES[n].judge, disputes: CASES[n].disputes && !gave('dispute'), reviewer: gave('review') ? 0 : CASES[n].reviewer }, a = next(plan, f, x.i.terms, now);   // a person who failed three times counts as somebody who never shows up: the dates then free the money
    if (POT[f.state] === 'waiting' && parked(n)) continue;
    if (a.do === 'wait') later.push(a.until); else if (a.do === 'stuck') throw trouble(n, a.why); else if (a.do !== 'done') { const was = J.lines.length; served[n] = ++turn; try { if (fault(`always ${n} ${a.do}`, true)) throw new Error(`${n} · ${a.do} fails, on order`); await act(n, a, f, x.i.terms, now); } catch (e) { if (!e.later) setAside(n, pause(n, a.do)); throw e; } if (J.lines.slice(was).some((l) => l.is === 'refused')) setAside(n, pause(n, a.do)); return false; }
    else done.push(n); }
  for (const n of names) { if (parked(n)) continue; if (isAside(n)) { soon = true; continue; } const x = pair(n); if (!x.i || !x.p) { const what = x.i ? 'deploy Payout' : 'deploy Inspector', was = J.lines.length; try { await (x.i ? deployPayout : deployInspector)(n); } catch (e) { if (!e.later) setAside(n, pause(n, what)); throw e; } if (J.lines.slice(was).some((l) => l.is === 'refused')) setAside(n, pause(n, what)); return false; }   // three tries in a row within seconds would be one try
    if (!mayPay) { const bad = await check(n); if (bad.length) stop(`the checker says no: ${bad.join(' | ')}`); log('the first pair is on the chain, nobody can change it, and the checker finds nothing wrong'); for (const s of FORGED) if (!refusedOk(s)) { const was = J.lines.length; await forge(s); if (!refusedOk(s) && J.lines.slice(was).some((l) => l.is === 'refused')) setAside(n, pause(n, s)); return false; } } }
  if (soon) { await sleep(SANDBOX ? 1500 : 5000); return false; }
  if (built.some((n) => !parked(n)) && !mayPay) return false;
  if (later.length) { await wait(Math.min(...later)); return false; }
  for (const n of names) if (J.landed('fund', n) && !done.includes(n)) throw new Error(`${n}: its money is in, and the chain doesn't show it going out yet`);
  if (!mayPay) stop('no forged answer was tested, so no money went in and nothing is proven');
  return true; }

// Something that never answers must not hold the money: 30 minutes without a step or a line of its own (the wallet's sync lines don't count), and the process ends. go.sh starts it again
let beat = process.uptime(); const alive = setInterval(() => { if (process.uptime() - beat > 1800) { console.log('nothing has moved for 30 minutes: ending this process'); process.exit(1); } }, 30000);
let fails = 0, exit = 1; log(`${LABEL} · ${J.lines.length} journal lines`);
try {
  const halt = () => { const l = J.lines.find((x) => x.is === 'STOP' || (x.is === 'landed' && x.step.startsWith('forged'))); if (l) throw Object.assign(new Error(`stopped before: ${l.why ?? `${l.step} landed`}`), { final: true }); };
  for (;;) { beat = process.uptime(); halt(); try { if (await step()) break; fails = 0; } catch (e) { if (e.final) throw e; if (e.parked || e.later) { await sleep(1000); continue; } log(`${++fails}. trouble: ${String(e?.message ?? e).slice(0, 400)}`); if (fails % 10 === 0) throw e; /* start afresh: go.sh calls again */ await close().catch(() => {}); await sleep(SANDBOX ? 4000 : 30000); } }
  for (const f of J.lines.filter((l) => l.is === 'forged, refused')) if (await seen(f.id)) stop('A FORGED ANSWER IS ON THE CHAIN AFTER ALL');
  const p = names.filter(parked); if (!J.lines.some((l) => l.is === 'DONE')) J.add({ is: 'DONE' }); log(p.length ? `DONE, BUT NOT ALL THREE: ${p.join(', ')} parked, no money in it` : 'ALL THREE POTS ARE DONE'); log(balancesLine(await (await open()).wallet.latest())); exit = 0;
} catch (e) { log(String(e?.message ?? e)); exit = e.final ? 3 : 1; } finally { await close().catch(() => {}); await closeChain(); }
process.exit(exit);
