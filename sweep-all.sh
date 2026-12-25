#!/bin/zsh
# all planted bugs in chunks of 6, so other jobs behind the same gate get a turn
cd ${0:A:h}; rm -f logs/sweep.tsv; N=$(node -p 'require("./bugs.json").length'); for ((a=1; a<=N; a+=6)); do ./gate.sh node sweep.mjs --from $a --to $((a+5)); done; echo DONE
