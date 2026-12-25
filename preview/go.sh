#!/bin/zsh
# Keeps the runner going: starts it again after a crash or a lost line, stops when it says "all done" (0) or "stopped for good" (3).
# A rehearsal also ends (9) when its own chain or the proof server is gone for half a minute, or after LIMIT minutes (12-23: it
# asked a dead node for 9 hours). Every run has a limit on its starts: 200, with pauses that grow to 10 minutes, so that is over a day.
# Money in a pot isn't lost then: start it again, or send refund or release yourself. A rehearsal gives up after 40.
[ -n "$SANDBOX" ] && [ "$SANDBOX" != 1 ] && { echo "SANDBOX can only be 1 or empty. Nothing done"; exit 3; }
cd ${0:A:h}; export LIVE=1; O=${SANDBOX:+sandbox/}; mkdir -p ${O}logs; S0=$SECONDS MAX=${STARTS:-${${SANDBOX:+40}:-200}} P=${PAUSE:-20}
one() { if [ "$SANDBOX" != 1 ]; then nice -n 10 node run.mjs; return $?; fi
  nice -n 10 node run.mjs & local p=$! dead=0 k=0; while kill -0 $p 2>/dev/null; do sleep 1; (( ++k % 10 )) && continue; if ./sandbox.sh alive; then dead=0; else (( ++dead >= 3 )) && { kill -9 $p; WHY="its own chain or the proof server is gone"; }; fi; (( SECONDS - S0 > ${LIMIT:-20} * 60 )) && { kill -9 $p; WHY="not finished after ${LIMIT:-20} minutes"; }; done; wait $p; }
for ((n=1; n<=MAX; n++)); do WHY= T=$SECONDS; one; c=$?; [ -n "$WHY" ] && { echo "REHEARSAL FAILED: $WHY"; exit 9; }; (( c == 0 || c == 3 )) && { echo "RUN ENDED: $c"; exit $c; }; (( n == MAX )) && break; (( SECONDS - T > 600 )) && P=${PAUSE:-20}
  echo "the runner left with $c, start $((n+1)) of at most $MAX in $P s"; sleep $P; [ -n "$PAUSE" ] || P=$(( P * 3 / 2 > 600 ? 600 : P * 3 / 2 )); done
echo "RUN ENDED: 9, after $MAX starts. Money may still be in the pots: look with ./status.sh"; exit 9
