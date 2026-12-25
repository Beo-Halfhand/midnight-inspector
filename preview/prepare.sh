#!/bin/zsh
# Builds both contracts with their keys (unless they are there), puts the builds and the checker next to this folder's packages, and
# builds the forger: Inspector with the judge check turned round, so that only a stranger can prove it. Run it behind ../gate.sh.
set -e; cd ${0:A:h}; for b in inspector payout; do [ -d ../managed/$b-keys/keys ] || { rm -rf ../managed/.new-$b; OUT=managed/.new-$b ../compile.sh $b; rm -rf ../managed/$b-keys; mv ../managed/.new-$b ../managed/$b-keys; }; done
rm -rf managed; mkdir -p managed lib; trap 'rm -rf managed/forger' ZERR INT TERM; for b in inspector payout; do cp -R ../managed/$b-keys managed/$b; done; cp ../lib/check.mjs lib/check.mjs
T=managed/.src; cp -R ../contracts $T; A='assert(roleId(secret()) == terms.judge, "only the judge");'; [ "$(grep -cF "$A" $T/inspector.compact)" = 1 ]
sed 's/assert(roleId(secret()) == terms.judge, "only the judge");/assert(roleId(secret()) != terms.judge, "forger");/' ../contracts/inspector.compact > $T/inspector.compact
SRC=preview/$T/inspector.compact OUT=preview/managed/forger ../compile.sh forger; rm -rf $T
for b in inspector payout; do for k in ../managed/$b-keys/keys/*.verifier; do cmp $k managed/$b/keys/${k:t}; done; done; cmp managed/inspector/keys/outcome.verifier managed/forger/keys/outcome.verifier
if cmp -s managed/inspector/keys/decide.verifier managed/forger/keys/decide.verifier; then echo "the forger has the honest key: it would prove nothing"; exit 1; fi
shasum -a 256 -c ../published-keys.sha256 >/dev/null || { echo "this build has other keys than the published ones (../published-keys.sha256)"; exit 1; }; echo "ready"
