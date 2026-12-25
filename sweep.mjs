#!/usr/bin/env node
// Planted bugs: change one thing in a contract, build it, run the tests. A bug the tests don't notice is "ALIVE".
//   node sweep.mjs [--only <text>] [--from n --to n]      run it behind ./gate.sh; writes logs/sweep.tsv
import { execFileSync, spawnSync } from 'node:child_process'; import { appendFileSync, cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), arg = (n, d) => { const i = process.argv.indexOf(n); return i < 0 ? d : process.argv[i + 1]; };
const all = JSON.parse(readFileSync(path.join(HERE, 'bugs.json'), 'utf8')), only = arg('--only'), pick = all.map((b, i) => [i + 1, b]).filter(([i, b]) => (!only || b.name.includes(only)) && i >= +arg('--from', 1) && i <= +arg('--to', all.length));
const files = readdirSync(path.join(HERE, 'test')).filter((f) => (process.env.TESTS ?? 'inspector.test.mjs,payout.test.mjs,after-review.test.mjs').split(',').includes(f)).map((f) => path.join('test', f)), T = path.join(HERE, 'managed', `.sweep-${process.pid}`);
const run = (env) => { const r = spawnSync('node', ['--test', '--test-reporter=tap', ...files], { cwd: HERE, encoding: 'utf8', timeout: 180000, env: { ...process.env, SWEEP: '1', ...env } });
  if (r.signal || r.error) return { bad: 'no verdict: ' + (r.signal ?? r.error) }; return { red: [...r.stdout.matchAll(/^\s*not ok \d+ - (.*)$/gm)].map((m) => m[1]).filter((x) => !x.endsWith('.test.mjs')), code: r.status }; };
const base = run({}); if (base.bad || base.code !== 0) { console.log('the tests fail without a planted bug:', base); process.exit(1); }
const calm = () => { while (+execFileSync('/usr/sbin/sysctl', ['-n', 'vm.loadavg'], { encoding: 'utf8' }).split(' ')[2] >= 60) execFileSync('sleep', ['15']); };
let alive = 0; for (const [i, b] of pick) { calm();
  rmSync(T, { recursive: true, force: true }); mkdirSync(T, { recursive: true }); cpSync(path.join(HERE, 'contracts'), path.join(T, 'src'), { recursive: true });
  const f = path.join(T, 'src', b.file + '.compact'), s = readFileSync(f, 'utf8'); if (s.split(b.from).length !== 2) { console.log(`${i} BROKEN ${b.name}: "from" is there ${s.split(b.from).length - 1} times`); alive++; continue; }
  writeFileSync(f, s.replace(b.from, () => b.to)); const keyed = b.file === 'inspector'; let out;
  try { execFileSync('compact', ['compile', '+0.37.0', ...(keyed ? [] : ['--skip-zk']), f, path.join(T, 'build')], { stdio: 'pipe' }); }
  catch (e) { console.log(`${i} BROKEN ${b.name}: ${String(e.stderr).slice(0, 200)}`); alive++; continue; }
  const r = run(keyed ? { INSPECTOR_BUILD: path.join(T, 'build') } : { PAYOUT_BUILD: path.join(T, 'build') });
  out = r.bad ? r.bad : r.red.length ? `caught by ${r.red.length}` : 'ALIVE'; if (out === 'ALIVE' && b.same) out = 'makes no difference: ' + b.same; else if (!out.startsWith('caught')) alive++;
  const line = `${i}\t${b.file}\t${b.name}\t${out}`; console.log(line); appendFileSync(path.join(HERE, 'logs', 'sweep.tsv'), line + '\n'); }
rmSync(T, { recursive: true, force: true }); console.log(alive ? `${alive} to look at` : 'every planted bug was noticed'); process.exitCode = alive ? 1 : 0;
