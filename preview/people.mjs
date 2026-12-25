// The three people of each case and the winner, all played by this script with THROWAWAY keys. Made on first use, kept in one file
// (mode 600, git-ignored), never printed. Only their public codes and addresses leave this file.
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs'; import { randomBytes } from 'node:crypto';
import { ROOT, W } from './wallet.mjs'; import { NETWORK } from './net.mjs'; import { mods, unhex } from './chain.mjs';
const FILE = `${ROOT}keys/roles-seed.json`, all = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
export const secretOf = (who) => { if (!/^(paid|flipped|nobody)\.(judge|disputer|reviewer|stranger|winner|salt)$/.test(who)) throw new Error(`nobody is called ${who}`); if (!all[who]) { all[who] = randomBytes(32).toString('hex'); const f = openSync(FILE + '.new', 'w', 0o600); writeSync(f, JSON.stringify(all)); fsyncSync(f); closeSync(f); renameSync(FILE + '.new', FILE); } return unhex(all[who]); };
export const codeOf = (who) => mods.inspector.pureCircuits.roleId(secretOf(who));
export const winner = (name) => String(W.createKeystore({ kind: 'schnorr', secret: secretOf(`${name}.winner`) }, NETWORK).getAddress());
