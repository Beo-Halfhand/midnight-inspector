// The chain does not run the constructor, so somebody can start either contract in any state. These build such states by
// compiling the same contract with a dishonest constructor, and check what an honest funder still gets.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync, writeFileSync, mkdirSync, cpSync } from 'node:fs'; import { execFileSync } from 'node:child_process';
import { makeWorld, refused, bytes32, hex, moneyOf, scratchDir } from './sim.mjs';
const HERE = new URL('../', import.meta.url).pathname, SKIP = process.env.SWEEP === '1', DAY = 86400n, W = { secret: ({ privateState: p }) => [p, p.sk] };
const honest = { inspector: process.env.INSPECTOR_BUILD ?? HERE + 'managed/inspector-keys', payout: process.env.PAYOUT_BUILD ?? HERE + 'managed/payout' };
function plant(file, from, to) { const d = scratchDir('planted'); mkdirSync(d, { recursive: true }); cpSync(HERE + 'contracts', d + '/src', { recursive: true }); const f = `${d}/src/${file}.compact`, s = readFileSync(f, 'utf8'); assert.equal(s.split(from).length, 2); writeFileSync(f, s.replace(from, () => to));
  execFileSync('compact', ['compile', '+0.37.0', ...(file === 'inspector' ? [] : ['--skip-zk']), f, d + '/build'], { stdio: 'pipe' }); return d + '/build'; }
async function world({ inspector = honest.inspector, payout = honest.payout, terms: change = {}, last } = {}) {
  const P = (await import(honest.inspector + '/contract/index.js')).pureCircuits, k = { judge: { sk: bytes32() }, disputer: { sk: bytes32() }, reviewer: { sk: bytes32() } }, T = 1_900_000_000n;
  const terms = { rules: bytes32(), judge: P.roleId(k.judge.sk), disputer: P.roleId(k.disputer.sk), reviewer: P.roleId(k.reviewer.sk), answerBy: T + 3600n, disputeBy: T + 7200n, reviewBy: T + 10800n, ...change };
  const i = await makeWorld({ build: inspector, witnesses: W, args: [terms] }), q = P.aboutOf(terms), to = { bytes: bytes32() }, back = { bytes: bytes32() };
  return { i, k, terms, q, to, back, p: await makeWorld({ build: payout, witnesses: {}, args: [{ bytes: i.self }, q, q, 70n, to, back, last ?? terms.reviewBy + 7n * DAY], calls: [i] }) };
}
const C = 'terms = disclose(t);\n}';
for (const [name, extra, why] of [
  ['already answered met', 'stage = Stage.answered; said = Answer.met;', /already an answer/], ['already reviewed met', 'stage = Stage.reviewed; said = Answer.met;', /already an answer/],
  ['disputed with no answer in it', 'stage = Stage.disputed;', /don't agree/], ['reviewed with no answer in it', 'stage = Stage.reviewed;', /don't agree/], ['waiting with an answer in it', 'said = Answer.met;', /don't agree/],
  ['an answer nobody can give', 'stage = Stage.answered; said = Answer.unproven;', /don't agree/],
]) test(`planted Inspector: ${name}: no money goes in`, { skip: SKIP }, async () => { const b = plant('inspector', C, `terms = disclose(t);\n  ${extra}\n}`), s = await world({ inspector: b }); assert(await refused(() => s.p.build({}, 'fund'), why)); });
test('planted Inspector: other terms than agreed: no money goes in', { skip: SKIP }, async () => { const b = plant('inspector', C, 'terms = Terms { ...disclose(t), reviewBy: (disclose(t.reviewBy) + 1) as Uint<64> };\n}'), s = await world({ inspector: b }); assert(await refused(() => s.p.build({}, 'fund'), /another question/)); });
test('planted Inspector: a dispute window of one second, agreed or not: no money goes in', { skip: SKIP }, async () => { const b = plant('inspector', '  checkTerms(disclose(t));\n', ''), s = await world({ inspector: b, terms: { disputeBy: 1_900_003_601n } }); assert(await refused(() => s.p.build({}, 'fund'), /disputeBy must be at least an hour/)); });
for (const st of ['funded', 'paid', 'refunded']) test(`planted Payout: starts as ${st} with nothing in it: takes no money and pays none`, { skip: SKIP }, async () => {
  const b = plant('payout', 'backstopAt = disclose(last);\n}', `backstopAt = disclose(last);\n  state = State.${st};\n}`), s = await world({ payout: b }); assert(await refused(() => s.p.build({}, 'fund'), /has had its money/));
  await s.i.call(s.k.judge, 'decide', 1, bytes32()); s.i.at(s.terms.disputeBy);
  if (st === 'funded') { const tx = await s.p.build({}, 'release'); assert.equal(s.p.land(tx), false); assert.match(s.p.lastLandError, /holds 0/); } else assert(await refused(() => s.p.build({}, 'release'), /no money in this pot/)); });
test('planted Payout: zero amount, one address twice, or no question: no money goes in', { skip: SKIP }, async () => { const b = plant('payout', '  checkSetup(disclose(a), disclose(q), disclose(to), disclose(back));\n', ''), s = await world(), P = [{ bytes: s.i.self }];
  for (const [args, why] of [[[s.q, s.q, 0n, s.to, s.back], /above zero/], [[s.q, s.q, 70n, s.to, s.to], /two addresses/], [[bytes32(), new Uint8Array(32), 70n, s.to, s.back], /what the answer is about/]]) { const p = await makeWorld({ build: b, witnesses: {}, args: [...P, ...args, s.terms.reviewBy + 7n * DAY], calls: [s.i] }); assert(await refused(() => p.build({}, 'fund'), why)); } });
test('a contract that lies about being final in the same question can take the pot: known limit, check the code first', { skip: SKIP }, async () => {
  const b = plant('inspector', 'const stands = ', 'const stands = s == Stage.answered || '), s = await world({ inspector: b }); await s.p.call({}, 'fund'); await s.i.call(s.k.judge, 'decide', 1, bytes32());
  const tx = await s.p.call({}, 'release'); assert.deepEqual(moneyOf(tx).sent.map((x) => [x.to, x.amount]), [[hex(s.to.bytes), 70n]]); assert(s.i.now < s.terms.disputeBy); });
