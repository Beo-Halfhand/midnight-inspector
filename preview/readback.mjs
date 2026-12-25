#!/usr/bin/env node
// Reads the whole run back from the chain and says whether it did what the design says. No keys, no wallet, sends nothing.
//   node readback.mjs [--short]     --short: only where the run stands. Ends 0 when every line is right and the run is done.
import { BUILDS, V9, chainNow, contractAt, facts, gql, hex, mods, rpc, seen, unhex, verdict } from './chain.mjs'; import { codeProblems, plain } from './lib/check.mjs';
import { ANSWER, CASES, POT, STAGE, next } from './story.mjs'; import { Journal } from './journal.mjs'; import { HOME, LABEL, NETWORK } from './net.mjs';
const AF = await import('@midnightntwrk/wallet-sdk-address-format'), say = (...x) => console.log(...x), J = new Journal(`${HOME}state/journal.jsonl`), short = process.argv.includes('--short'), { now, height } = await chainNow(); let bad = 0;
const ok = (what, good, more = '') => { if (!good) bad++; say(good ? 'ok  ' : 'BAD ', what, plain(more)); }, addr = (h) => AF.MidnightBech32m.encode(NETWORK, new AF.UnshieldedAddress(Buffer.from(h, 'hex'))).asString(), dust = (s) => Number(BigInt(s) / 10n ** 9n) / 1e6;
const pt = (s) => new Date(s * 1000).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', dateStyle: 'short', timeStyle: 'short' }), last = J.lines.at(-1);
say(`${LABEL} · node ${plain(await rpc('system_version')).slice(0, 60)} · block ${height}, ${pt(now)} PT · last line in the journal: ${last ? `${last.is}${last.step ? ` ${last.step}` : ''}${last.why ? `, ${plain(last.why)}` : ''}, ${pt(Date.parse(last.at) / 1000)}` : 'none'}`);
const want = { paid: ['paid', 'met', 'release'], flipped: ['refunded', 'notMet', 'refund'], nobody: ['refunded', 'unproven', 'refund'] }; let feeSum = 0n;
for (const n of Object.keys(CASES)) {
  const i = J.deployed('deploy Inspector', n), p = J.deployed('deploy Payout', n); if (!i || !p) { say(`${n}: not deployed yet`); if (!short) bad++; continue; }
  const f = await facts(i.address, p.address), a = next(CASES[n], f, i.terms, now), v = await verdict(i.address, mods.inspector.pureCircuits.aboutOf(Object.fromEntries(Object.entries(i.terms).map(([k, x]) => [k, typeof x === 'string' ? unhex(x) : BigInt(x)]))), now);
  say(`${n}: case ${STAGE[f.stage]}, answer ${ANSWER[v.answer]}${v.final ? ', final' : ''}, pot ${POT[f.state]} with ${Number(f.holds) / 1e6} tNIGHT${a.do === 'done' ? '' : ` · next: ${a.do}${a.until ? ` until ${pt(a.until)} PT` : ''}`}`);
  if (short) continue;
  const [pot, answer, out] = want[n], end = J.landed(out, n), t = end && await seen(end.id), to = addr(out === 'release' ? p.winner : p.sponsor), got = (t?.made ?? []).filter((o) => o.owner === to && o.value === p.amount);
  ok(`${n}: the pot ended "${pot}"`, POT[f.state] === pot); ok(`${n}: Inspector itself answers "${answer}", final`, ANSWER[v.answer] === answer && v.final); ok(`${n}: the pot is empty`, f.holds === 0n);
  ok(`${n}: ${Number(p.amount) / 1e6} tNIGHT went to the ${out === 'release' ? 'winner' : 'sponsor'}, in one piece`, got.length === 1, t ? `block ${t.block}` : 'no payment found');
  const x = await contractAt(p.address), y = await contractAt(i.address), code = [...codeProblems('pot', x, BUILDS.payout), ...codeProblems('Inspector', y, BUILDS.inspector)]; ok(`${n}: still the published code, and nobody can change it`, !code.length, code.join(' | '));
  const t0 = t?.time, due = n === 'paid' ? i.terms.disputeBy : n === 'nobody' ? i.terms.answerBy : 0; ok(`${n}: not paid before its time`, t0 >= due, due ? `${t0 - due} s after` : 'a review is final at once');
}
if (!short) {
  const no = J.lines.filter((l) => l.is === 'forged, refused'); ok('two forged answers refused by the node, before any money went in', new Set(no.map((l) => l.step)).size === 2 && J.lines.indexOf(no.at(-1)) < J.lines.findIndex((l) => l.step === 'fund') && !J.lines.some((l) => l.is === 'TAKEN')); for (const l of no) ok(`${l.step}: not on the chain`, !(await seen(l.id)), l.why);
  const all = J.lines.filter((l) => l.is === 'landed'), par = V9.LedgerParameters.deserialize(Buffer.from((await gql('{ block { ledgerParameters } }')).block.ledgerParameters, 'hex')), rows = [];
  for (const l of all) { const t = await seen(l.id), raw = (await gql(`{ transactions(offset:{identifier:"${l.id}"}) { raw } }`)).transactions[0].raw, tx = V9.Transaction.deserialize('signature', 'proof', 'binding', Buffer.from(raw, 'hex')); feeSum += BigInt(t.fee);
    const [k, share] = Object.entries(par.normalizeFullness(tx.cost(par))).sort((a, b) => b[1] - a[1])[0], s = J.lines.find((x) => x.is === 'sending' && x.id === l.id); rows.push(`${l.case} · ${l.step} | ${t.status} | ${t.block} | ${pt(t.time)} | ${dust(t.fee).toFixed(3)} | ${t.bytes} | ${(100 * share).toFixed(1)}% ${k} | ${(s.proofMs / 1000).toFixed(1)}`); if (t.status !== 'SUCCESS') bad++; }
  for (const l of J.lines.filter((x) => ['gone', 'refused'].includes(x.is))) ok(`${l.case} · ${l.step}, ${l.is === 'gone' ? 'written off' : 'refused'}: not on the chain`, !(await seen(l.id)));   // a wrong write-off would be a double send
  const steps = all.filter((l) => l.ok).map((l) => `${l.case} ${l.step}`); ok('nothing landed twice', new Set(steps).size === steps.length); ok('nothing is still open', J.open().length === 0); ok('the run says it is done', J.lines.some((l) => l.is === 'DONE') && !J.lines.some((l) => ['STOP', 'parked'].includes(l.is)));
  say('\nstep | status | block | PT | fee DUST | bytes | biggest share of a block | proofs s'); rows.forEach((r) => say(r)); say(`all fees: ${dust(feeSum).toFixed(3)} DUST over ${all.length} transactions`); say('contracts:'); for (const n of Object.keys(CASES)) for (const s of ['Inspector', 'Payout']) say(`  ${n} ${s} ${J.deployed(`deploy ${s}`, n)?.address}`); say(bad ? `${bad} BAD` : 'EVERYTHING READ BACK AS DESIGNED'); process.exitCode = bad ? 1 : 0; }
process.exit();
