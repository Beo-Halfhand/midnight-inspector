#!/usr/bin/env node
// The first run: one pair deployed that nobody can change, looked at by the checker, two forged answers that the node must refuse,
// then three pots (paid, objected and flipped, nobody shows up). Start it again after any stop: it reads the journal and the
// chain and goes on from there. LIVE=1 sends. Ends 0 = all done, 3 = stopped for good (see the last line), else start it again.
await import('./lock.mjs');     // first of all: nobody else is at work here. Only then are the journal and the keys read
await import('./runner.mjs');
