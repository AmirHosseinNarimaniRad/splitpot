#!/usr/bin/env bash
# Runs the three B5 flows against a deployed SplitPot and prints every transaction hash.
#
#   tools/e2e-flows.sh <rpc-url> <splitpot-address> [fork]
#
# Needs Foundry on the PATH and four keystores in ~/.foundry/keystores: splitpot-deployer (the
# payee) and splitpot-payer1..3, all protected by the password in $PASSWORD_FILE
# (default ~/.splitpot-test/password.txt). Test wallets only.
#
# With the third argument `fork` it first funds the deployer on a `make fork` chain and moves time
# forward. Without it, the deployer must already hold tQDAY and tUSD8, and the script waits real time.
set -euo pipefail

RPC=${1:?usage: e2e-flows.sh <rpc-url> <splitpot-address> [fork]}
POT=${2:?usage: e2e-flows.sh <rpc-url> <splitpot-address> [fork]}
MODE=${3:-live}
PASSWORD_FILE=${PASSWORD_FILE:-$HOME/.splitpot-test/password.txt}
SHARE=100000 # 0.1 tUSD8
TUSD8_MASTER_MINTER=0x4d4b7031D35B74215bebe33F6AF6e682Ea99d0b1

TOKEN=$(cast call "$POT" "token()(address)" --rpc-url "$RPC")
addr() { cast wallet address --account "splitpot-$1" --password-file "$PASSWORD_FILE"; }
DEPLOYER=$(addr deployer)

log() { printf '%-30s %s\n' "$1" "$2"; }
fail() { echo "CHECK FAILED: $*" >&2; exit 1; }
expect() { [ "$2" = "$3" ] || fail "$1: expected $3, got $2"; }

# send <wallet> <to> <signature-or-nothing> [args]: sends a transaction and sets HASH. Fails on revert.
send() {
  local who=$1 out
  shift
  out=$(cast send --legacy --json --rpc-url "$RPC" --account "splitpot-$who" --password-file "$PASSWORD_FILE" "$@")
  HASH=$(echo "$out" | grep -o '"transactionHash":"0x[0-9a-fA-F]*"' | head -1 | cut -d'"' -f4)
  [ "$(echo "$out" | grep -o '"status":"0x[01]"' | head -1 | cut -d'"' -f4)" = "0x1" ] || fail "reverted: $*"
}
bal() { cast call "$TOKEN" "balanceOf(address)(uint256)" "$1" --rpc-url "$RPC" | awk '{print $1}'; }
now() { cast block latest --field timestamp --rpc-url "$RPC"; }
state() { cast call "$POT" "stateOf(uint256)(uint8)" "$1" --rpc-url "$RPC" | awk '{print $1}'; }

wait_until() {
  if [ "$MODE" = fork ]; then
    cast rpc evm_setNextBlockTimestamp "$1" --rpc-url "$RPC" >/dev/null
    cast rpc evm_mine --rpc-url "$RPC" >/dev/null
  else
    echo "  waiting for the deadline ($1), now $(now)"
    while [ "$(now)" -lt "$1" ]; do sleep 15; done
  fi
}

# create <creator> <seats> <seconds until deadline> <title>: sets POT_ID and DEADLINE
create() {
  DEADLINE=$(($(now) + $3))
  send "$1" "$POT" "createPot(address,uint128,uint32,uint64,string)" "$DEPLOYER" "$SHARE" "$2" "$DEADLINE" "$4"
  POT_ID=$(cast call "$POT" "potCount()(uint256)" --rpc-url "$RPC" | awk '{print $1}')
  log "  createPot #$POT_ID ($2 seats)" "$HASH"
}
approve() { send "$1" "$TOKEN" "approve(address,uint256)" "$POT" "$SHARE"; log "  approve $1" "$HASH"; }
pay() { approve "$1"; send "$1" "$POT" "pay(uint256)" "$2"; log "  pay $1" "$HASH"; }
refund() { send "$1" "$POT" "refund(uint256)" "$2"; log "  refund $1" "$HASH"; }

echo "chain $(cast chain-id --rpc-url "$RPC"), SplitPot $POT, tUSD8 $TOKEN"
P1=$(addr payer1)
P2=$(addr payer2)
P3=$(addr payer3)

if [ "$MODE" = fork ]; then
  cast rpc anvil_setBalance "$DEPLOYER" 0x8ac7230489e80000 --rpc-url "$RPC" >/dev/null
  cast rpc anvil_setBalance "$TUSD8_MASTER_MINTER" 0x56BC75E2D63100000 --rpc-url "$RPC" >/dev/null
  cast rpc anvil_impersonateAccount "$TUSD8_MASTER_MINTER" --rpc-url "$RPC" >/dev/null
  cast send "$TOKEN" "configureMinter(address,uint256)" "$TUSD8_MASTER_MINTER" 1000000000000000 \
    --from "$TUSD8_MASTER_MINTER" --unlocked --rpc-url "$RPC" >/dev/null
  cast send "$TOKEN" "mint(address,uint256)" "$DEPLOYER" 5000000 --from "$TUSD8_MASTER_MINTER" --unlocked --rpc-url "$RPC" >/dev/null
fi

echo
echo "== Funding the payers from the deployer (0.2 tQDAY and 0.3 tUSD8 each)"
for pair in "payer1 $P1" "payer2 $P2" "payer3 $P3"; do
  set -- $pair
  send deployer "$2" --value 0.2ether
  log "  tQDAY to $1" "$HASH"
  send deployer "$TOKEN" "transfer(address,uint256)" "$2" 300000
  log "  tUSD8 to $1" "$HASH"
done

echo
echo "== Flow 1: the pot fills and the payee is paid"
payee_before=$(bal "$DEPLOYER")
create payer1 3 900 "B5 flow 1: complete"
id1=$POT_ID
pay payer1 "$id1"
pay payer2 "$id1"
pay payer3 "$id1"
expect "pot state (1 = Completed)" "$(state "$id1")" 1
expect "payee received" "$(($(bal "$DEPLOYER") - payee_before))" $((SHARE * 3))
echo "  OK: pot #$id1 is Completed and the payee received $((SHARE * 3)) base units"

echo
echo "== Flow 2: the pot expires and the payers take their shares back"
before1=$(bal "$P1")
before2=$(bal "$P2")
create payer1 3 700 "B5 flow 2: expire"
id2=$POT_ID
pay payer1 "$id2"
pay payer2 "$id2"
expect "balance of payer1 after paying" "$(bal "$P1")" $((before1 - SHARE))
wait_until "$DEADLINE"
expect "pot state (2 = Expired)" "$(state "$id2")" 2
refund payer1 "$id2"
refund payer2 "$id2"
expect "payer1 balance after refund" "$(bal "$P1")" "$before1"
expect "payer2 balance after refund" "$(bal "$P2")" "$before2"
echo "  OK: pot #$id2 is Expired and both payers got their share back"

echo
echo "== Flow 3: two payers race for the last seat"
before3=$(bal "$P3")
create payer1 2 900 "B5 flow 3: race"
id3=$POT_ID
pay payer1 "$id3"
approve payer2
approve payer3
# Both send pay() for the last seat with a fixed gas limit, so the loser is mined and reverts
# on chain instead of being stopped at gas estimation. --async returns before they are mined.
h2=$(cast send --legacy --async --gas-limit 400000 --rpc-url "$RPC" --account splitpot-payer2 --password-file "$PASSWORD_FILE" "$POT" "pay(uint256)" "$id3")
h3=$(cast send --legacy --async --gas-limit 400000 --rpc-url "$RPC" --account splitpot-payer3 --password-file "$PASSWORD_FILE" "$POT" "pay(uint256)" "$id3")
for _ in $(seq 1 60); do
  s2=$(cast receipt "$h2" status --rpc-url "$RPC" 2>/dev/null || true)
  s3=$(cast receipt "$h3" status --rpc-url "$RPC" 2>/dev/null || true)
  [ -n "$s2" ] && [ -n "$s3" ] && break
  sleep 3
done
log "  pay payer2 (status $s2)" "$h2"
log "  pay payer3 (status $s3)" "$h3"
echo "$s2 $s3" | grep -Eqw '(1|true|success)' || fail "neither race payment succeeded"
echo "$s2 $s3" | grep -Eqw '(0|false|failed)' || fail "both race payments succeeded"
expect "pot state (1 = Completed)" "$(state "$id3")" 1
echo "  OK: pot #$id3 is Completed. One payment won the last seat and the other reverted"

echo
echo "All three flows passed. Pots: #$id1 (complete), #$id2 (expire and refund), #$id3 (race)."
