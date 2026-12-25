// One case of your own on the local chain. Started by ../case.sh. It plays everybody: it holds the secrets of the judge, the person who
// may object and the reviewer. A case lives in cases/<n>/: case.json (what everybody may see, and it never changes after the start), keys.json
// (the secrets, mode 600), evidence.json (what the judge looked at, in words) and journal.jsonl (what was sent). Test money only.
import { createHash, randomBytes } from 'node:crypto'; import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'; import { fileURLToPath } from 'node:url';
import { HOME, NETWORK, SANDBOX } from './net.mjs'; if (!SANDBOX) { console.log('start this with ../case.sh: it is for the chain on this computer only'); process.exit(2); }
import { NIGHT_RAW, W, dustOf, nightCoins, openWallet, registeredCount } from './wallet.mjs'; import { BUILDS, chainNow, closeChain, contractAt, deployOf, facts, hex, latest, look, mods, rpc, sender, sleep, unhex, verdict } from './chain.mjs';
import { Journal } from './journal.mjs'; import { ANSWER, POT, STAGE } from './story.mjs'; import { checkBeforeFunding, codeProblems, plain, trace } from './lib/check.mjs';
const AF = await import('@midnightntwrk/wallet-sdk-address-format'), DIR = fileURLToPath(new URL('../cases/', import.meta.url)), P = mods.inspector.pureCircuits, MIN = 60, DAY = 86400;
let beat = Date.now(); const say = (...x) => { beat = Date.now(); console.log(...x); }, fail = (m) => { throw Object.assign(new Error(m), { ours: true }); }, clock = (s) => new Date(Number(s) * 1000).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const coded = (text, salt) => new Uint8Array(createHash('sha256').update(text).update(unhex(salt)).digest());   // the text and a random part, so a short text can't be guessed
const addr = (h) => AF.MidnightBech32m.encode(NETWORK, new AF.UnshieldedAddress(Buffer.from(h, 'hex'))).asString(), night = (n) => `${Number(n) / 1e6} tNIGHT`;
const words = { 1: 'met', 2: 'not met', 3: 'nobody decided in time' }, yes = (w) => ({ met: 1, 'not-met': 2 }[w] ?? fail('say met or not-met'));

// ---- the command line
const [cmd, ...rest] = process.argv.slice(2), opt = {}, free = []; const KNOWN = { new: ['amount', 'answer', 'object', 'review', 'winner', 'no-money'] }[cmd] ?? ['case'];
const save = (n, c) => { const f = `${DIR}${n}/case.json`; writeFileSync(f + '.new', JSON.stringify(c, null, 1) + '\n'); renameSync(f + '.new', f); };
const numbers = () => (existsSync(DIR) ? readdirSync(DIR).filter((x) => /^\d+$/.test(x)).map(Number).sort((a, b) => a - b) : []);
const thisChain = () => rpc('chain_getBlockHash', [1]);   // every new local chain has its own first block
const termsOf = (c) => ({ rules: unhex(c.terms.rules), judge: unhex(c.terms.judge), disputer: unhex(c.terms.disputer), reviewer: unhex(c.terms.reviewer), answerBy: BigInt(c.terms.answerBy), disputeBy: BigInt(c.terms.disputeBy), reviewBy: BigInt(c.terms.reviewBy) });

let w = null, S = null, J = null;
// a chain that went away answers nothing, and the wallet would wait for it for ever
setInterval(() => { if (Date.now() - beat > 300000) { console.log(`nothing has moved for 5 minutes, so this stops here. ${J?.open().length ? 'Something was sent and may still arrive. ' : ''}Is the chain still there? ./case.sh status`); process.exit(3); } }, 5000);
/** What was sent before and never seen to arrive (this program was stopped, or the chain was slow). Empty: nothing is on its way. */
async function onItsWay() { const left = []; for (const o of J.open()) { const { now, tx } = await look(o.id); if (tx) J.add({ is: 'landed', ok: tx.status === 'SUCCESS', step: o.step, case: o.case, id: o.id, ...tx }); else if (now > o.dies + 120) J.add({ is: 'gone', step: o.step, case: o.case, id: o.id }); else left.push(`"${o.step}" was sent and may still arrive, until ${clock(o.dies + 120)}`); } return left; }
async function wallet() { if (!w) { const mark = `${HOME}state/chain`, first = await thisChain(), last = existsSync(mark) ? readFileSync(mark, 'utf8') : ''; if (last !== first) { mkdirSync(`${HOME}state`, { recursive: true, mode: 0o700 }); if (existsSync(`${HOME}state/wallet.json`)) renameSync(`${HOME}state/wallet.json`, `${HOME}state/wallet-of-an-older-chain.json`); writeFileSync(mark, first); }   // another copy of this folder may have started a new chain
    w = await openWallet(() => {}); S = await sender(w, J, () => {}); } await w.wallet.waitForSyncedState(); return S; }
/** Sends one transaction and waits until the chain shows it. */
async function land(step, n, made, sources) {
  const r = await S.send({ step, case: n }, made, sources), dies = J.lines.find((l) => l.is === 'sending' && l.id === r.id).dies; if (r.took === false) fail(`the node refused it: ${r.why}`);
  for (let was = 0; ; ) { const { now, tx } = await look(r.id); if (now !== was) { was = now; beat = Date.now(); } if (tx) { J.add({ is: 'landed', ok: tx.status === 'SUCCESS', step, case: n, id: r.id, ...tx }); if (tx.status !== 'SUCCESS') fail(`${step} failed on the chain (${tx.status}, block ${tx.block})`); return { ...tx, id: r.id }; } if (now > dies + 120) fail(`${step} never reached the chain. Nothing was changed`); await sleep(2000); } }

async function make() {
  const text = free[0]; if (!text?.trim() || free.length > 1) fail('say what has to be done, in quotes: ./case.sh new "The bridge is painted by Friday"');
  if (plain(text) !== text) fail(`there is a line break or a character nobody can see in these words: "${plain(text).slice(0, 300)}". Leave it out, or everybody who checks this case gets a warning`); if (text.length > 2000) fail('at most 2,000 characters. Put longer rules in a file of their own, and its name or code in here');
  const num = (k, d, least, most) => { const v = opt[k] ?? String(d); if (!/^\d+(\.\d{1,6})?$/.test(v) || +v < least || +v > most) fail(`--${k} must be a number from ${least} to ${most}${k === 'amount' ? ' (tNIGHT)' : ' (minutes)'}`); return +v; }, whole = (k, d, least) => { const v = num(k, d, least, 100000); if (!Number.isInteger(v)) fail(`--${k} is in whole minutes`); return v; };
  const amount = BigInt(Math.round(num('amount', 10, 0.000001, 1000000) * 1e6)), answer = whole('answer', 60, 10), object = whole('object', 60, 60), review = whole('review', 60, 60);
  let winner = null; if (opt.winner) { try { winner = hex(AF.MidnightBech32m.parse(opt.winner).decode(AF.UnshieldedAddress, NETWORK).data); } catch { fail('--winner must be an unshielded address of the local chain: mn_addr_undeployed1…'); } }
  for (let k = 0; ; k++) { try { await chainNow(true); break; } catch (e) { if (k >= 40) throw e; await sleep(1500); } }   // a chain that has just started shows only its first block, with an old date
  const n = (numbers().at(-1) ?? 0) + 1, dir = `${DIR}${n}/`, keys = Object.fromEntries(['judge', 'disputer', 'reviewer', ...(winner ? [] : ['winner'])].map((k) => [k, hex(randomBytes(32))])); mkdirSync(dir, { recursive: true }); writeFileSync(`${dir}keys.json`, JSON.stringify(keys, null, 1) + '\n', { mode: 0o600, flag: 'wx' });
  J = new Journal(`${dir}journal.jsonl`); winner ??= String(W.createKeystore({ kind: 'schnorr', secret: unhex(keys.winner) }, NETWORK).getAddress());
  say(`case ${n}: "${text}"`); const s = await wallet(), st = await w.latest(); if (registeredCount(st) < nightCoins(st).length && dustOf(st) < 20n * 10n ** 15n) { await s.register(); for (let k = 0; k < 60 && dustOf(await w.latest()) < 20n * 10n ** 15n; k++) await sleep(2000); }
  const { now } = await chainNow(true), salt = hex(randomBytes(32)), sponsor = String(w.ks.getAddress()), role = (k) => hex(P.roleId(unhex(keys[k])));
  const terms = { rules: hex(coded(text, salt)), judge: role('judge'), disputer: role('disputer'), reviewer: role('reviewer'), answerBy: now + answer * MIN, disputeBy: now + (answer + object) * MIN, reviewBy: now + (answer + object + review) * MIN };
  const c = { network: NETWORK, text, salt, chain: await thisChain(), terms, amount: String(amount), winner, sponsor, backstopAt: terms.reviewBy + 7 * DAY, inspector: null, pot: null }; save(n, c);
  const about = P.aboutOf(termsOf(c)), i = await s.deploy('inspector', [termsOf(c)]); c.inspectorTx = (await land('deploy Inspector', n, i.unproven, i.sources)).id; c.inspector = i.address; save(n, c); say(`  Inspector is on the chain   ${i.address}`);
  await wallet(); const p = await s.deploy('payout', [{ bytes: unhex(c.inspector) }, about, about, amount, { bytes: unhex(winner) }, { bytes: unhex(sponsor) }, BigInt(c.backstopAt)]); c.potTx = (await land('deploy the pot', n, p.unproven, p.sources)).id; c.pot = p.address; save(n, c); say(`  the pot is on the chain     ${p.address}`);
  if (!opt['no-money']) return fund(n, c); say(`  no money went in. For the others: cases/${n}/case.json\n`); return show(n, c); }
/** The check, and only then the money. */
async function fund(n, c) {
  const amount = BigInt(c.amount), agreed = { terms: termsOf(c), amount, beneficiary: { bytes: unhex(c.winner) }, sponsor: { bytes: unhex(c.sponsor) }, backstopAt: BigInt(c.backstopAt) }, on = { pot: await contractAt(c.pot), inspector: await contractAt(c.inspector), potDeploy: await deployOf(c.potTx, c.pot), inspectorDeploy: await deployOf(c.inspectorTx, c.inspector), potAddress: c.pot, inspectorAddress: c.inspector, builds: BUILDS, now: latest((await chainNow()).now) };
  const bad = await checkBeforeFunding({ ...on, agreed }); if (bad.length) fail(`the check says no, so no money went in: ${bad.join(' | ')}`); if ((await checkBeforeFunding({ ...on, agreed: { ...agreed, amount: amount + 1n } })).length !== 1) fail('the check did not notice a wrong amount, so no money went in');
  say('  checked: both are the published code and started empty, nobody can change them, and the question, the amount and the addresses are yours');
  const s = await wallet(), f = await s.call('payout', c.pot, 'fund', []); const t = await land('fund', n, f.unproven, f.sources); say(`  ${night(amount)} went into the pot, block ${t.block}\n`); return show(n, c); }

/** What the chain says about a case, and what may happen next. */
async function where(c) { const way = await onItsWay(),  { now } = await chainNow(), f = await facts(c.inspector, c.pot), v = await verdict(c.inspector, P.aboutOf(termsOf(c)), now); return { way, now, f, v, stage: STAGE[f.stage], pot: POT[f.state] }; }
async function show(n, c) {
  const { way, now, f, v, stage, pot } = await where(c), t = c.terms, X = Number(n) === numbers().at(-1) ? '' : ` --case ${n}`, line = (a, b) => say(`  ${a.padEnd(11)} ${b}`);
  say(`case ${n}: "${plain(c.text)}"   (now ${clock(now)})`); for (const x of way) line('on its way', x);
  line('the pot', pot === 'waiting' ? 'empty, no money went in' : pot === 'funded' ? `holds ${night(f.holds)}` : `empty: ${night(c.amount)} went to ${pot === 'paid' ? `the winner, ${addr(c.winner)}` : `the sponsor, ${addr(c.sponsor)}`}`);
  line('the answer', stage === 'waiting' ? (v.final ? words[3] : `none yet. The judge has until ${clock(t.answerBy)}`) : stage === 'answered' ? `${words[f.said]}, says the judge. ${v.final ? 'Nobody objected: final' : `Not final: open to objection until ${clock(t.disputeBy)}`}` : stage === 'disputed' ? (v.final ? `${words[3]}: the reviewer stayed silent` : `the judge said ${words[f.said]}, and somebody objected. The reviewer has until ${clock(t.reviewBy)}`) : `${words[f.said]}, says the reviewer. Final`);
  if (pot === 'funded') {
    line('next', v.final ? `./case.sh pay${X}   sends it ${v.answer === 1 ? 'to the winner' : 'back to the sponsor'}` : stage === 'waiting' ? `./case.sh answer met${X}   or not-met. If nobody answers, pay sends the money back from ${clock(t.answerBy)}` : stage === 'answered' ? `./case.sh object${X}   or wait until ${clock(t.disputeBy)}, then ./case.sh pay${X}` : `./case.sh review met${X}   or not-met. If the reviewer stays silent, pay sends the money back from ${clock(t.reviewBy)}`);
    if (now >= c.backstopAt) line('or', `./case.sh back${X}   sends it back to the sponsor: a week has passed and nobody pressed pay`); else line('at worst', `if the money is still there on ${clock(c.backstopAt)}, ./case.sh back${X} sends it back to the sponsor from then on, whatever the answer was`); }
  if (pot === 'waiting') line('next', stage === 'waiting' && now < t.answerBy ? `./case.sh fund${X}   checks both contracts and puts ${night(c.amount)} in` : 'nothing: it is too late to put money in. Start a new case');
  line('contracts', `Inspector ${c.inspector}`); line('', `the pot   ${c.pot}`);
  const bad = [...codeProblems('the pot', await contractAt(c.pot), BUILDS.payout), ...codeProblems('Inspector', await contractAt(c.inspector), BUILDS.inspector)]; line('the code', bad.length ? `NOT AS PUBLISHED: ${bad.join(' | ')}` : 'both contracts are the published code, and nobody can change them'); }

async function open(n) {
  const all = numbers(); n ??= all.at(-1); if (!all.includes(Number(n))) fail(n ? `there is no case ${plain(n)}` : 'no case yet. Start with: ./case.sh new "what has to be done"'); const c = JSON.parse(readFileSync(`${DIR}${n}/case.json`, 'utf8'));
  if (c.chain !== await thisChain()) fail(`case ${n} was on a chain that is gone. Start a new one with ./case.sh new`); if (!c.pot) fail(`case ${n} was never finished: there is no pot. Start a new one with ./case.sh new`); if (!c.potTx || !c.inspectorTx) fail(`case ${n} was made with an older version of this. Start a new one with ./case.sh new`); J = new Journal(`${DIR}${n}/journal.jsonl`); return [Number(n), c]; }
async function act(n, c) {
  const room = { answer: 2, review: 1 }[cmd] ?? 0; if (free.length > room) fail(`too many words: ${free.slice(room).map(plain).join(' ')}. Put text in quotes`);
  const { way, now, v, f, stage, pot } = await where(c), t = c.terms, key = (k) => ({ sk: unhex(JSON.parse(readFileSync(`${DIR}${n}/keys.json`, 'utf8'))[k]) }), late = (by, what) => { if (now >= by) fail(`too late to ${what}: the time was over at ${clock(by)}`); };
  let step; if (cmd === 'answer') { const a = yes(free[0]); if (pot === 'waiting') fail('there is no money in this pot yet: ./case.sh fund first'); if (stage !== 'waiting') fail(`there is already an answer: ${words[f.said]}. A judge answers once`); if (way.length) fail(`${way.join('. ')}. Nothing sent now: look with ./case.sh status first`); late(t.answerBy, 'answer'); const seen = free[1] ?? '', salt = hex(randomBytes(32)); writeFileSync(`${DIR}${n}/evidence.json`, JSON.stringify({ text: seen, salt }, null, 1) + '\n'); step = ['inspector', 'decide', [a, coded(seen, salt)], key('judge')]; }
  if (cmd === 'fund') { if (pot !== 'waiting') fail('this pot has had its money'); if (stage !== 'waiting') fail('there is already an answer, so it is too late to put money in'); late(t.answerBy, 'put money in'); if (way.length) fail(`${way.join('. ')}. Nothing sent now: look with ./case.sh status first`); return fund(n, c); }
  if (cmd === 'object') { if (stage === 'waiting') fail('there is no answer to object to yet'); if (stage !== 'answered') fail('somebody has objected already'); late(t.disputeBy, 'object'); step = ['inspector', 'dispute', [], key('disputer')]; }
  if (cmd === 'review') { const a = yes(free[0]); if (stage === 'reviewed') fail('the reviewer has decided already, and that is the last word'); if (stage !== 'disputed') fail('nobody has objected, so there is nothing to review'); late(t.reviewBy, 'review'); step = ['inspector', 'review', [a], key('reviewer')]; }
  if (cmd === 'pay' || cmd === 'back') { if (pot === 'waiting') fail('there is no money in this pot'); if (pot !== 'funded') fail(`this pot has paid already: ${pot === 'paid' ? 'the winner has the money' : 'it went back to the sponsor'}`); } if (cmd === 'pay') { if (!v.final) { await show(n, c); fail('\nNothing sent: the answer is not final yet'); } step = ['payout', v.answer === 1 ? 'release' : 'refund', [], {}]; }
  if (cmd === 'back') { if (now < c.backstopAt) fail(`too early: that is possible from ${clock(c.backstopAt)} on`); step = ['payout', 'backstop', [], {}]; }
  await wallet(); const [build, circuit, args, who] = step, made = await S.call(build, build === 'payout' ? c.pot : c.inspector, circuit, args, who), tx = await land(circuit, n, made.unproven, made.sources);
  const to = addr(circuit === 'release' ? c.winner : c.sponsor); if ((cmd === 'pay' || cmd === 'back') && !tx.made.some((o) => o.owner === to && String(o.value) === c.amount)) fail(`the call is in block ${tx.block}, but the chain doesn't show ${night(c.amount)} going to ${to}`);
  say(`done, in block ${tx.block}`); if (cmd === 'pay' || cmd === 'back') say(`the chain shows ${night(c.amount)} going to ${to}, in transaction ${tx.hash}`); say(''); await show(n, c); }

let code = 3; try {
  for (let i = 0; i < rest.length; i++) { const m = /^--(.+)$/.exec(rest[i]); if (!m) { free.push(rest[i]); continue; } if (!KNOWN.includes(m[1])) fail(`${cmd} doesn't know --${plain(m[1])}`); if (m[1] === 'no-money') { opt[m[1]] = true; continue; } if (rest[i + 1] === undefined) fail(`--${m[1]} needs a value`); opt[m[1]] = rest[++i]; }
  if (cmd === 'new') await make(); else { const [n, c] = await open(opt.case); if (cmd === 'status') await show(n, c); else await act(n, c); }
  code = 0;
} catch (e) { console.error(trace(e)); const m = String(e?.message ?? e); say(e?.ours ? m : `it went wrong: ${plain(m).slice(0, 400)}\n${J?.open().length ? 'Something was sent and may still arrive. Look with ./case.sh status in a minute.\n' : ''}The details are in logs/case-errors.log`); } finally { if (w) await w.close().catch(() => {}); await closeChain().catch(() => {}); }
process.exitCode = code; process.stdout.write('', () => process.exit(code));
