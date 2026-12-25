#!/bin/zsh
# A case of your own on a chain on this computer. Test money, and you play all three people. Only check can look at Preview, and
# it only reads there.
usage() { cat <<'U'
  ./case.sh new "what has to be done"    sets everything up: a chain, both contracts, the check, and 10 tNIGHT in the pot
      --amount 10                        tNIGHT in the pot
      --answer 60 --object 60 --review 60   minutes for each step (answer at least 10, the other two at least 60)
      --no-money                         leaves the pot empty, so you or somebody else can check it first
      --winner mn_addr_undeployed1…      who gets the money. Left out: an address made up for this case
  ./case.sh check <case.json>            before you put money in: is this pot what the file says? Sends nothing. Also for Preview. YES is about paying
  ./case.sh fund                         checks again, then puts the money in (new does this by itself)
  ./case.sh answer met|not-met ["the evidence"]   as the judge
  ./case.sh object                       as the person who may object
  ./case.sh review met|not-met           as the reviewer: the last word
  ./case.sh pay                          anybody: sends the money where the final answer says
  ./case.sh back                         anybody, a week after the last date: back to the sponsor, whatever the answer
  ./case.sh status                       where the case is, and what can happen next. Reads only
  ./case.sh down                         takes the chain away, and every case on it (also those of another copy of this folder)
  The commands work on your newest case. For an older one: --case 1
U
}
(( ${CASE_DEPTH:=0} < 1 )) || { echo "case.sh was started by itself: stopped" >&2; exit 1; }; export CASE_DEPTH=1
HERE=$PWD; cd ${0:A:h}; export SANDBOX=1; unset FRESH CRASH FORGE_HONEST; no() { print -r -- "$1"; exit 1; }
HANGS="the chain on this computer is there but doesn't answer. Wait a minute and try again. If it stays like that: ./case.sh down, which also deletes its cases"
proof() { preview/sandbox.sh alive || { echo "starting the proof server"; preview/sandbox.sh proof || exit 1; }; }
# every time, not only after a build: your build has the published keys, and the checker is the newest one
same() {
  (cd preview && shasum -a 256 -c ../published-keys.sha256 >/dev/null 2>&1) || no "your build of the contracts doesn't have the published keys (published-keys.sha256). If the contracts here are unchanged, delete managed and preview/managed and try again. Nothing done"
  cmp -s lib/check.mjs preview/lib/check.mjs || cp lib/check.mjs preview/lib/check.mjs
}
# what every command needs once: packages, and the contracts built with your own compiler
build() {
  node -e 'const [a,b]=process.versions.node.split(".");process.exit(+a>22||(+a===22&&+b>=12)?0:1)' 2>/dev/null || no "this needs Node 22.12 or newer"
  if [ ! -f preview/managed/forger/keys/decide.verifier ]; then [ -f .local ] && . ./.local; compact compile +0.37.0 --version >/dev/null 2>&1 || no "the Compact compiler 0.37.0 isn't installed. Get it with: compact update 0.37.0 --no-set-default"; fi
  mkdir -p logs
  [ -f preview/node_modules/.done ] || { echo "downloading packages (once)"; (cd preview && npm ci --no-audit --no-fund > ../logs/npm.log 2>&1) || no "npm failed, see logs/npm.log"; touch preview/node_modules/.done; }
  [ -f preview/managed/forger/keys/decide.verifier ] || { echo "building the contracts (once)"; GATE_SAY=3 ./gate.sh ./preview/prepare.sh 3>&1 > logs/build.log 2>&1 || no "the build failed, see logs/build.log"; }
  same
}
case $1 in
new) (( $# > 1 )) || { usage; exit 2; }
  docker info >/dev/null 2>&1 || no "Docker isn't running. Start it and try again"
  build
  if preview/sandbox.sh chain; then proof; elif preview/sandbox.sh there; then no "$HANGS"
  else { docker image inspect midnightntwrk/midnight-node:2.1.101 >/dev/null 2>&1 && echo "starting a chain on this computer" || echo "starting a chain on this computer. Docker downloads about 1.6 GB first"; }; preview/sandbox.sh up 2> logs/chain.log | grep -v '^up$'; preview/sandbox.sh alive || no "the chain didn't start, see logs/chain.log. Before you try again: ./case.sh down"; fi;;
answer|object|review|pay|back|status|fund) docker info >/dev/null 2>&1 || no "Docker isn't running, so the chain can't answer. Start Docker and try again"
  [ -d preview/managed/payout ] || no 'no case yet. Start with: ./case.sh new "what has to be done"'; preview/sandbox.sh chain || { preview/sandbox.sh there && no "$HANGS"; no "there is no chain here any more, and its cases went with it. ./case.sh new starts a new one"; }; same; [ $1 = status ] || proof;;
check) (( $# == 2 )) || { usage; exit 2; }; unset MIDNIGHT_PROOF_SERVER; F=$2; [[ $F == /* ]] || F=$HERE/$F; [ -d $F ] && no "that is a folder. The file is case.json in it"; [ -f $F ] || no "there is no such file"; build
  case $(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).network' $F 2>/dev/null) in undeployed) preview/sandbox.sh chain || no "COULD NOT CHECK, so pay nothing: this case is on the chain of one computer, and that chain isn't running here";; preview) unset SANDBOX;; *) no "COULD NOT CHECK, so pay nothing: this file is damaged or incomplete, or not a case file for a chain I know (undeployed or preview). Ask for it again";; esac
  node preview/check-pot.mjs $F 2> logs/case-errors.log; e=$?; (( e == 0 )) && exit 0; (( e == 3 )) || echo "COULD NOT CHECK, so pay nothing. See logs/case-errors.log"; exit 1;;
down) docker info >/dev/null 2>&1 || no "Docker isn't running, so nothing was taken away"; L=$(preview/sandbox.sh down); [ -z "$L" ] || no "still there: $L"; echo "the chain is gone, and every case on it. What stays: cases/ with the test keys, and Docker's images"; exit 0;;
*) [ -z "$1" ] || [ "$1" = help ] || [ "$1" = --help ] || echo "I don't know that command. What I know:"; usage; [ -z "$1" ] || [ "$1" = help ] || [ "$1" = --help ]; exit $(( $? * 2 ));; esac
mkdir -p logs; node preview/case.mjs "$@" 2> logs/case-errors.log; e=$?
(( e == 3 )) && exit 1   # it has said why
(( e )) && { echo "it stopped unexpectedly. See where the case is with ./case.sh status. More in logs/case-errors.log"; exit 1; }; exit 0
