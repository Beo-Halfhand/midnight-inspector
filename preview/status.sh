#!/bin/zsh
# Read only: is the run alive, and where is every pot on the chain?
cd ${0:A:h}; unset FRESH; [ -n "$SANDBOX" ] && { echo "SANDBOX is set here: unset it first"; exit 2; }; if [ "$TRY" = 1 ]; then export SANDBOX=1; O=sandbox/ PORT=47206; else unset SANDBOX; O= PORT=47205; fi
if lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then echo "running"; elif [ -f ${O}logs/run.log ]; then echo "not running: $(grep 'RUN ENDED' ${O}logs/run.log | tail -1)"; else echo "not started yet"; fi
[ -f ${O}logs/run.log ] && grep -vE "RPC-CORE|API/INIT|API-WS|RUN ENDED|sync|restored|^ +at " ${O}logs/run.log | tail -1 | cut -c1-200
node readback.mjs --short 2>/dev/null
