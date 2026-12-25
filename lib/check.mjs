// Before you put money in: is this pot, and the Inspector it asks, exactly the published code, with nobody who can change it, and
// about the question you agreed on? It checks code and numbers. It can't see who owns an address, what the rules text says, whether
// the three people are real, independent and agreed, or what a network upgrade does later. Reads only. It takes contract states and deployments
// as the chain gives them (ledger-v9 ContractState and ContractDeploy), so it works the same on a local ledger and on what an indexer returns.
import { readFileSync, readdirSync } from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
import { ContractState as RtState, createCircuitContext, createConstructorContext } from '@midnight-ntwrk/compact-runtime'; import { ContractOperation } from '@midnightntwrk/ledger-v9';
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { console.log('This is a library and has checked nothing. Use: ./case.sh check <case.json>'); process.exit(2); }
const hex = (u) => Buffer.from(u).toString('hex'), name = (x) => (typeof x === 'string' ? x : Buffer.from(x).toString());
/** Words that somebody else chose, made safe for a screen: whatever can't be seen is written out, so it can't start a new line, move the
 * cursor, turn the text round or hide what follows. So are three spaces or more in a row, which could push words onto a line of their own. */
export const plain = (x) => String(x).replace(/[\p{C}\p{Zl}\p{Zp}\p{DI}\u2800\ufffc\u{1d159}\u{13441}\u{13442}\u{16fe4}\u0334-\u0338\u0488\u0489\u20d0-\u20f0]|(?<=\p{M}{2})\p{M}|(?! )\p{Zs}| {3,}/gu, (c) => [...c].map((y) => `\\u{${y.codePointAt(0).toString(16)}}`).join(''));
/** An error for a log file: the message made safe, and below it where in our own code it happened. */
export const trace = (e) => [plain(e?.message ?? e), ...(e?.cause ? [`because: ${plain(e.cause?.message ?? e.cause)}`] : []), ...String(e?.stack ?? '').split('\n').filter((l) => /^ {4}at \S/.test(l)).map((l) => '    ' + plain(l.trim()))].join('\n');
/** The tNIGHT a contract holds. Other tokens don't count: anybody can make one and call it money. */
export const nightIn = (state) => [...state.balance].reduce((s, [t, v]) => (t.tag === 'unshielded' && /^0{64}$/.test(t.raw) ? s + v : s), 0n);
/** Problems with one contract's code and control, against a build folder compiled with keys. [] = none. A circuit's entry can
 * hold a second key in an older format, and `.verifierKey` shows only one, so the whole entry is compared. */
export function codeProblems(what, state, build) {
  const want = new Map(readdirSync(path.join(build, 'keys')).filter((f) => f.endsWith('.verifier')).map((f) => { const o = new ContractOperation(); o.verifierKey = new Uint8Array(readFileSync(path.join(build, 'keys', f))); return [f.slice(0, -9), o]; })), out = [], have = state.operations().map(name);
  for (const n of have) if (!want.has(n)) out.push(`${what} has a circuit that isn't in the published code: "${plain(n).slice(0, 100)}"`);
  for (const [n, k] of want) { if (!have.includes(n)) out.push(`${what} lacks the circuit ${n}`); else { const o = state.operation(n); if (hex(o.verifierKey ?? new Uint8Array()) !== hex(k.verifierKey)) out.push(`${what}: the circuit ${n} is other code`); else if (hex(o.serialize()) !== hex(k.serialize())) out.push(`${what}: the circuit ${n} carries something besides the published key`); } }
  const m = state.maintenanceAuthority; if (m.committee.length !== 0 || m.threshold < 1) out.push(`${what} can be changed later: ${m.committee.length} maintenance key(s), ${m.threshold} needed`);
  return out;
}
/** Problems that only mean "too late": the contracts are in order, but the pot takes no money any more. */
export const LATE = ['the pot has had its money', 'there is already an answer', 'the time to answer is over'];
/**
 * `potDeploy` and `inspectorDeploy` are the deploy actions out of the two deploy transactions. An address is a hash of its whole deployment,
 * the first state included, so it can't be another contract's. The chain takes any first state: a pot that says it was paid, or the right
 * numbers in a shape that the circuits can't read. So the published constructors are run here with what you agreed on, and both first states
 * must be exactly what they make. Last of all the pot's own `fund` is tried out here, on these two states: what it refuses, the chain refuses too.
 * @param {object} o  pot, inspector: ContractState · potDeploy, inspectorDeploy: ContractDeploy · potAddress, inspectorAddress: hex, where you
 *   read them · builds: { payout, inspector } folders with keys · now: the chain's time in seconds · agreed: { terms, amount, beneficiary,
 *   sponsor, backstopAt } as YOU know them
 * @returns {Promise<string[]>} problems; empty = go ahead
 */
export async function checkBeforeFunding({ pot, inspector, potDeploy, inspectorDeploy, potAddress, inspectorAddress, builds, agreed, now }) {
  for (const [k, v] of Object.entries({ pot, inspector, potDeploy, inspectorDeploy, potAddress, inspectorAddress, builds, agreed, now })) if (v === undefined || v === null) throw new Error(`${k} is missing`);
  for (const k of ['terms', 'amount', 'beneficiary', 'sponsor', 'backstopAt']) if (agreed[k] === undefined) throw new Error(`agreed.${k} is missing`);
  potAddress = potAddress.toLowerCase(); inspectorAddress = inspectorAddress.toLowerCase(); now = BigInt(now);
  const out = [...codeProblems('the pot', pot, builds.payout), ...codeProblems('Inspector', inspector, builds.inspector)]; if (out.length) return out;   // what other code keeps on its ledger can't be read as if it were ours
  for (const [what, d, a] of [['the pot', potDeploy, potAddress], ['Inspector', inspectorDeploy, inspectorAddress]]) if (d.address !== a) out.push(`the deployment shown for ${what} belongs to ${d.address}, not to ${a}`);
  out.push(...codeProblems('the pot, when it was deployed,', potDeploy.initialState, builds.payout), ...codeProblems('Inspector, when it was deployed,', inspectorDeploy.initialState, builds.inspector)); if (out.length) return out;
  const load = (b) => import(pathToFileURL(path.resolve(b, 'contract/index.js')).href), P = await load(builds.payout), I = await load(builds.inspector), rt = (s) => RtState.deserialize(s.serialize());
  const p = P.ledger(rt(pot).data), i = I.ledger(rt(inspector).data), p0 = P.ledger(rt(potDeploy.initialState).data), i0 = I.ledger(rt(inspectorDeploy.initialState).data), about = I.pureCircuits.aboutOf(agreed.terms), same = (what, a, b) => { if (a !== b) out.push(`${what}: ${a}, agreed ${b}`); };
  same('the pot asks the contract at', hex(p.judge.bytes), inspectorAddress); same('the question in the pot', hex(p.about), hex(about)); same('the case the pot asks for', hex(p.caseId), hex(about));
  same('the question in Inspector', hex(I.pureCircuits.aboutOf(i.terms)), hex(about)); same('the amount', p.amount, agreed.amount); same('the beneficiary', hex(p.beneficiary.bytes), hex(agreed.beneficiary.bytes)); same('the sponsor', hex(p.sponsor.bytes), hex(agreed.sponsor.bytes)); same('backstopAt', p.backstopAt, agreed.backstopAt);
  if (p0.state !== 0) out.push('the pot was deployed as if it had already had its money'); if (i0.stage !== 0 || i0.said !== 0 || i0.evidence.some((b) => b)) out.push('Inspector was deployed with an answer already written in it');
  if (p.state === 1 && nightIn(pot) !== p.amount) out.push(`the pot says the money is in, but it holds ${nightIn(pot)} of ${p.amount}`);
  for (const f of [() => I.pureCircuits.checkTerms(i.terms), () => P.pureCircuits.checkSetup(p.amount, p.about, p.beneficiary, p.sponsor)]) try { f(); } catch (e) { out.push(reason(e)); }
  if (p.backstopAt < i.terms.reviewBy + 604800n) out.push('the way back opens less than 7 days after the last possible answer, so this pot takes no money'); if (p.backstopAt > now + 34560000n - 300n) out.push('the way back is more than 400 days away, or within 5 minutes of that, so this pot takes no money now');   // 5 minutes: `now` can be ahead of the chain's own clock
  // the whole first state, shapes and extra fields included: the readers above look at values only
  if (!out.length) for (const [what, C, d, s, untouched, ...args] of [['the pot', new P.Contract({}), potDeploy, pot, p.state === 0, { bytes: bytes(inspectorAddress) }, about, about, agreed.amount, agreed.beneficiary, agreed.sponsor, agreed.backstopAt], ['Inspector', new I.Contract({ secret: () => { throw new Error('not needed'); } }), inspectorDeploy, inspector, i.stage === 0, agreed.terms]]) try {
    const own = whole((await C.initialState(createConstructorContext({}, '00'.repeat(32)), ...args)).currentContractState);
    if (whole(rt(d.initialState)) !== own) out.push(`${what} was not deployed the way the published constructor does it`); else if (untouched && whole(rt(s)) !== own) out.push(`${what} is not as it was made`);
  } catch (e) { out.push(`${what}: ${reason(e)}`); }
  const late = [p.state !== 0, i.stage !== 0, now >= i.terms.answerBy]; late.forEach((x, k) => { if (x) out.push(LATE[k]); });
  if (!out.length) try {
    const at = (x, what) => (x === inspectorAddress ? what : undefined), crossContract = { stateProvider: { getContractState: async (_b, x) => at(x, rt(inspector)) }, moduleProvider: { resolve: (x) => at(x, async () => I) } };
    await new P.Contract({}).impureCircuits.fund(createCircuitContext({ circuitId: 'fund', contractAddress: potAddress, coinPublicKeyOrZswapState: '00'.repeat(32), contractState: rt(pot).data, privateState: {}, time: Number(now), parentBlockHash: '00'.repeat(32), crossContract }));
  } catch (e) { out.push(`the pot itself refuses the money: ${reason(e)}`); }
  return out;
}
const bytes = (h) => new Uint8Array(Buffer.from(h, 'hex'));
/** Everything on a contract's ledger, with the type of every field, as text. */
const whole = (s) => JSON.stringify(s.data.state.encode(), (_, v) => (v instanceof Uint8Array ? hex(v) : v instanceof Map ? [...v] : typeof v === 'bigint' ? String(v) : v));
const reason = (e) => plain(e?.message ?? e).replace('failed assert: ', '').slice(0, 300);
