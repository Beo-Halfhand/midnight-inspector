#!/bin/zsh
# The Preview run of 2026-12-24 was started with an earlier version of this. You don't need it for a case of your own (that is ../case.sh).   ./start.sh --check  looks and sends nothing · ./start.sh --go  starts it
# The run gets a session of its own, so it goes on when its window closes. --go again after a restart of the computer is
# safe: it goes on from its journal and the chain, and a second runner refuses to work. TRY=1: the same against the local chain.
[ -n "$SANDBOX" ] && { echo "SANDBOX is set here, so it isn't clear which chain you mean. Nothing done (TRY=1 is the rehearsal)"; exit 2; }; [ -n "$TRY" ] && [ "$TRY" != 1 ] && { echo "TRY can only be 1. Nothing done"; exit 2; }
cd ${0:A:h}; unset CRASH FORGE_HONEST FRESH LIMIT STARTS PAUSE; if [ "$TRY" = 1 ]; then export SANDBOX=1; O=sandbox/ PORT=47206 NET="the local rehearsal chain"; else O= PORT=47205 NET="Midnight Preview"; fi; LOG=${O}logs/run.log; bad=0; mkdir -p ${O}logs
say() { if [ "$1" = 0 ]; then echo "ok    $2"; else echo "STOP  $2"; bad=1; fi }
alive() { lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; }
check() { alive && { echo "it is already running. Look with ./status.sh"; exit 0; }
  curl -sf -m 5 ${MIDNIGHT_PROOF_SERVER:-http://127.0.0.1:6300}/health >/dev/null; say $? "the proof server answers"
  G=$(git status --porcelain --untracked-files=no . ../lib ../contracts ../compile.sh ../published-keys.sha256 2>&1) && [ -z "$G" ]; say $? "nothing changed since the last commit ($(git log -1 --format=%h -- . ../lib ../contracts))"
  shasum -a 256 -c ../published-keys.sha256 >/dev/null 2>&1; say $? "the built contracts have the published keys"
  cmp -s ../lib/check.mjs lib/check.mjs; say $? "the run uses the newest checker"
  ! grep -q '"is":"STOP"' ${O}state/journal.jsonl 2>/dev/null; say $? "no earlier run has stopped for good"
  B0=$(node balance.mjs 2>&1); B=$(echo "$B0" | grep "tNIGHT" | tail -1); N=$(echo "$B" | sed -n 's/.*tNIGHT \([0-9]*\).*/\1/p'); if grep '"step":"fund"' ${O}state/journal.jsonl 2>/dev/null | grep -qv '"is":"refused"'; then say 0 "it goes on where it was, money may be in the pots. In the wallet: ${N:-nothing to read} tNIGHT"; [ -n "$N" ] || echo "NOTE  the wallet can't be read now, and the run will keep trying: $(echo "$B0" | grep -i 'error:' | head -1 | cut -c1-200)"; else [ "${N:-0}" -ge 30 ]; say $? "the wallet holds ${N:-?} tNIGHT, it needs 30"; fi; }
echo "network: $NET"
case $1 in
--check) check; (( bad )) && exit 1; echo "ready. Nothing was sent. Start with: ./start.sh --go";;
--go) check; (( bad )) && { echo "not started"; exit 1; }
  perl -MPOSIX -e 'exit if fork; POSIX::setsid(); exec @ARGV' /bin/zsh -c "exec caffeinate -i ./go.sh >> $LOG 2>&1 < /dev/null"
  for i in {1..20}; do sleep 1; alive && { echo "started. It goes on when you close this window. Look with ./status.sh"; exit 0; }; done; echo "it did not start: $(tail -1 $LOG)"; exit 1;;
*) echo "use --check or --go"; exit 2;; esac
