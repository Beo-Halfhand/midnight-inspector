#!/bin/zsh
# both contracts, plain and with keys. One heavy step at a time (gate.sh)
cd ${0:A:h}
./gate.sh ./compile.sh inspector --skip-zk || exit 1; ./gate.sh ./compile.sh payout --skip-zk || exit 1
OUT=managed/inspector-keys ./gate.sh ./compile.sh inspector || exit 1; OUT=managed/payout-keys ./gate.sh ./compile.sh payout || exit 1
for x in meter fake; do SRC=test/stand-in/$x.compact OUT=managed/$x-keys ./gate.sh ./compile.sh $x || exit 1; done
./gate.sh compact compile +0.31.1 test/stand-in/old.compact managed/old-keys || exit 1   # an old-format key for run/check-run.mjs
./gate.sh ./sizes.sh inspector payout
