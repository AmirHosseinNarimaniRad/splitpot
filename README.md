# SplitPot

A group checkout in tUSD8 on **QDay Aevum testnet** (chain `44005`).

Based on [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit) (MIT, PQA Labs), commit `e87bcff`.
See [NOTICE.md](NOTICE.md).

One person creates a pot: who gets paid, the share each person pays, how many seats, and a deadline.
Each address pays one share. The payment that fills the last seat sends the total to the payee in the
same transaction. If the deadline passes first, each payer withdraws their own share.

- No owner or admin, no fees, no edits, no upgradeability.
- Shanghai EVM (Aevum doesn't support Cancun opcodes).
- The full design, including every way funds could get stuck or be abused, is in [DESIGN.md](DESIGN.md).

> **Status:** work in progress. The contract and its unit tests are written. The web app is not
> built yet, and nothing is deployed on Aevum testnet.

---

## Quickstart

You need [Node 22+](https://nodejs.org), [pnpm](https://pnpm.io/installation) and
[Foundry](https://book.getfoundry.sh/getting-started/installation).

```bash
git clone --recursive <this repo>
cd splitpot
make install          # Solidity libs + JS packages
make build            # compile + Shanghai opcode check
make test             # unit tests (local, no network)
```

## Network details

| | |
|---|---|
| Network | QDay Aevum Testnet |
| Chain ID | `44005` |
| RPC | `https://rpc-test.qday.info` (HTTPS only, no WebSocket) |
| Explorer | https://explorer-test.qday.info |
| Gas token | tQDAY (18 decimals) |
| EVM version | Shanghai |
| tUSD8 | `0x456569838f1d43009A91ebA4263147Afd7233483`, 6 decimals |

## Contract

[`contracts/src/SplitPot.sol`](contracts/src/SplitPot.sol)

| Function | Who | What |
|---|---|---|
| `createPot(payee, share, seats, deadline, title)` | anyone | Creates a pot. Moves no tokens. |
| `pay(potId)` | anyone, once per pot | Pulls one share (approve it first). The last seat sends the total to the payee. |
| `refund(potId)` | each payer, once | After the deadline of a pot that didn't fill, returns that payer's share. |
| `getPot(potId)`, `getPayers(potId)`, `stateOf(potId)` | views | Everything the web app needs, with no event scanning. |

Limits: 2 to 100 seats, a deadline 10 minutes to 30 days out, a title of at most 64 bytes.

**Never send tokens to the SplitPot contract directly.** They don't belong to any pot and can't be recovered.

## Commands

```
make install        Fetch Solidity libs and JS packages
make build          Compile contracts and check they are Shanghai-safe
make test           Unit tests (local, no network)
make test-fork      Tests against the real tUSD8 on a local fork of Aevum
make check          Build, tests and typecheck
make anvil          Empty local chain (31337) with Aevum's EVM rules
make fork           Local copy of Aevum testnet on 127.0.0.1:8555 (chain 440050)
make deploy-local   Deploy MockUSD8 + SplitPot to `make anvil`
make deploy-fork    Deploy SplitPot (real tUSD8) to `make fork`
make deploy-aevum   Deploy SplitPot to Aevum testnet (ACCOUNT=<keystore>)
make mint           `make anvil` only: mint MockUSD8 (TO=, SPLITPOT=, AMOUNT=)
make deal           `make fork` only: give TO tUSD8 and tQDAY
make dev            Start the web app on http://localhost:3000
```

Deploying to Aevum uses a Foundry keystore (`cast wallet import <name> --interactive`), so no private
key is ever written to a file. Use a wallet made only for testing.

## Project layout

```
contracts/
  src/SplitPot.sol          the contract
  src/mocks/MockUSD8.sol    local tUSD8 stand-in (anyone can mint), from the starter kit
  test/SplitPot.t.sol       unit and fuzz tests (IDs match DESIGN.md)
  test/mocks/               test-only tokens: pause/blacklist, reentrancy
  script/Deploy.s.sol       deploys to anvil, a fork or Aevum
packages/aevum/           chain config, ABIs, getLogsChunked
web/                      Next.js app (wagmi + RainbowKit)
tools/check-shanghai.mjs  fails the build on Cancun-only opcodes
```

## License

MIT. See [LICENSE](LICENSE). Copyright (c) 2026 PQA Labs (Aevum Starter Kit) and SplitPot contributors.
Third-party licenses are listed in [NOTICE.md](NOTICE.md).
