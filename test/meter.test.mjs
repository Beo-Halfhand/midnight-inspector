// verdict@1 is shared: the same payout build, unchanged, waits for a Meter round instead of an Inspector case.
import test from 'node:test'; import assert from 'node:assert/strict';
import { makeWorld, refused, bytes32, hex, moneyOf } from './sim.mjs';
const M = new URL('../managed/', import.meta.url).pathname, METER = `${M}meter-keys`, PAYOUT = process.env.PAYOUT_BUILD ?? `${M}payout`, Z = new Uint8Array(32), DAY = 86400n;
const W = { secret: ({ privateState: p }) => [p, p.sk], mine: ({ privateState: p }) => [p, p.at ?? { nonce: Z, amount: 0n }], next: ({ privateState: p }) => [p, p.nonce], change_: ({ privateState: p }) => [p, p.step], openings: ({ privateState: p }) => [p, p.all] };
async function round(each) {
  const P = (await import(`${METER}/contract/index.js`)).pureCircuits, org = { sk: bytes32() }, aud = { sk: bytes32() }, ppl = Array.from({ length: 8 }, () => ({ sk: bytes32() }));
  const w = await makeWorld({ build: METER, witnesses: W, args: [P.organiserId(org.sk), P.auditorId(aud.sk), 500n, 250n, 5n] }), id = new Uint8Array(32); id[0] = 1;
  const to = { bytes: bytes32() }, back = { bytes: bytes32() }, p = await makeWorld({ build: PAYOUT, witnesses: {}, args: [{ bytes: w.self }, id, P.aboutOf(1n, 500n), 70n, to, back, w.now + 10n * DAY], calls: [w] });
  assert(await refused(() => p.build({}, 'fund'), /another question/), 'the round has not started');
  await w.call(org, 'openRound', ppl.map((x) => P.pseudonym(x.sk, 1n, w.self)), w.now, 3600n, 3600n); await p.call({}, 'fund'); assert.equal(p.holdings(), 70n);
  for (let i = 0; i < 5; i++) { const nonce = bytes32(); await w.call({ ...ppl[i], nonce, step: [false, each] }, 'change', BigInt(i)); ppl[i].at = { nonce, amount: each }; }
  assert(await refused(() => p.build({}, 'release'), /not final/)); w.wait(4000n);
  return { w, p, aud, to, back, prove: (yes) => w.call({ ...aud, all: ppl.map((x) => x.at ?? { nonce: Z, amount: 0n }) }, 'prove', yes) };
}
const sent = (tx) => moneyOf(tx).sent.map((x) => [x.to, x.amount]);
test('a round that reached its goal pays the beneficiary', async () => { const s = await round(100n); await s.prove(true); assert.deepEqual(sent(await s.p.call({}, 'release')), [[hex(s.to.bytes), 70n]]); assert.equal(s.p.holdings(), 0n); });
test('a round that did not pays the sponsor back', async () => { const s = await round(99n); await s.prove(false); assert(await refused(() => s.p.build({}, 'release'), /not met/)); assert.deepEqual(sent(await s.p.call({}, 'refund')), [[hex(s.back.bytes), 70n]]); });
test('a round nobody proved pays the sponsor back', async () => { const s = await round(100n); s.w.wait(4000n); assert(await refused(() => s.p.build({}, 'refund'), /not final/)); await s.w.call({}, 'finish'); assert.deepEqual(sent(await s.p.call({}, 'refund')), [[hex(s.back.bytes), 70n]]); });
