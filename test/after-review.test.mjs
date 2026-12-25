// What a second reader found, and what only another judge than Inspector can show. Needs managed/fake-keys and meter-keys.
import test from 'node:test'; import assert from 'node:assert/strict'; import { makeWorld, refused, bytes32, hex, moneyOf } from './sim.mjs';
const M = new URL('../managed/', import.meta.url).pathname, PAYOUT = process.env.PAYOUT_BUILD ?? `${M}payout`, Z = new Uint8Array(32), DAY = 86400n, T = 1_900_000_000n;
async function fake({ to = { bytes: bytes32() }, back = { bytes: bytes32() }, last = T + 3600n + 7n * DAY } = {}) {
  const j = await makeWorld({ build: `${M}fake-keys`, witnesses: {} }), q = bytes32(), say = (o) => j.call({}, 'set', { about: q, answer: 0, who: Z, final: false, endsBy: T + 3600n, ...o }); await say({});
  return { j, q, say, to, back, p: await makeWorld({ build: PAYOUT, witnesses: {}, args: [{ bytes: j.self }, bytes32(), q, 70n, to, back, last], calls: [j] }) }; }
const sent = (tx) => moneyOf(tx).sent.map((x) => [x.to, x.amount]);
test('time is up but nobody has ended the question: no money goes in, to the second', async () => {
  const s = await fake(); s.j.at(T + 3600n); assert(await refused(() => s.p.build({}, 'fund'), /failed assert: the time to answer is over/)); s.j.at(T + 3599n); await s.p.call({}, 'fund'); assert.equal(s.p.holdings(), 70n); });
test('built in time, landing when time is up: refused by the chain', async () => { const s = await fake(); s.j.at(T + 3599n); const tx = await s.p.build({}, 'fund'); s.j.at(T + 3600n); assert.equal(s.p.land(tx), false); assert.equal(s.p.holdings(), 0n); });
for (const [n, o] of [['beneficiary', { to: { bytes: Z } }], ['sponsor', { back: { bytes: Z } }]]) test(`an empty ${n} address is refused`, async () => { assert(await refused(() => fake(o), /an address is empty/)); });
test('an answer that names a winner pays nobody by name; the backstop still brings the money back', async () => {
  const s = await fake(); await s.p.call({}, 'fund'); await s.say({ answer: 1, who: bytes32(), final: true }); assert(await refused(() => s.p.build({}, 'release'), /names a winner/)); assert(await refused(() => s.p.build({}, 'refund'), /not against paying/));
  s.j.at(T + 3600n + 7n * DAY); assert.deepEqual(sent(await s.p.call({}, 'backstop')), [[hex(s.back.bytes), 70n]]); });
test('a final answer about another question, or "none" called final, moves nothing', async () => {
  const s = await fake(); await s.p.call({}, 'fund'); await s.say({ about: bytes32(), answer: 1, final: true }); assert(await refused(() => s.p.build({}, 'release'), /another question/)); await s.say({ about: bytes32(), answer: 2, final: true }); assert(await refused(() => s.p.build({}, 'refund'), /another question/));
  await s.say({ answer: 0, final: true }); assert(await refused(() => s.p.build({}, 'release'), /not met/)); assert(await refused(() => s.p.build({}, 'refund'), /not against paying/)); });
test('no money for a judge that calls "none" final, or already has an answer that is not final', async () => { const s = await fake(); await s.say({ final: true }); assert(await refused(() => s.p.build({}, 'fund'), /already an answer/)); await s.say({ answer: 1 }); assert(await refused(() => s.p.build({}, 'fund'), /already an answer/)); });
test('a judge that changes a final answer: the old payment is refused, the pot pays once', async () => {
  const s = await fake(); await s.p.call({}, 'fund'); await s.say({ answer: 1, final: true }); const old = await s.p.build({}, 'release'); await s.say({ answer: 2, final: true }); assert.equal(s.p.land(old), false); await s.p.call({}, 'refund');
  await s.say({ answer: 1, final: true }); assert(await refused(() => s.p.build({}, 'release'), /no money in this pot/)); assert.equal(s.p.holdings(), 0n); });
