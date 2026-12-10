# SplitPot

A group checkout in tUSD8 on **QDay Aevum testnet** (chain `44005`).

Based on [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit) (MIT, PQA Labs), commit `e87bcff`.
See [NOTICE.md](NOTICE.md).

Splitting a bill usually means one person pays the whole thing up front and then chases everyone else
for weeks. SplitPot turns it around: one person creates a pot that says who gets paid, how much each
person owes and by when. Everyone pays their own share into the pot, and the moment the last seat is
paid, the full total goes to the payee in that same transaction. If the group doesn't fill the pot in
time, the money isn't stuck with anyone: after the deadline, each payer can withdraw their own share.
There is no owner, no fee and no admin key; the rules are fixed when the pot is created.

**Live demo:** https://splitpot-pi.vercel.app/ (Aevum testnet; you need a browser wallet with tQDAY for gas and tUSD8).
**Demo video:** https://youtu.be/GqcendY9VIw
Sample pots: [#1](https://splitpot-pi.vercel.app/pot/1) completed, [#2](https://splitpot-pi.vercel.app/pot/2) expired and refunded,
[#5](https://splitpot-pi.vercel.app/pot/5) completed through the web app.
The contract source is [verified on the Aevum explorer](https://explorer-test.qday.info/address/0xAFda5F1dd2fD797bE0b101756267Fa826CA410b2?tab=contract).

---

## How it works

1. **Fixed at creation:** the payee, the share, the number of seats (2 to 100) and the deadline
   (10 minutes to 30 days ahead). Nothing can be edited or cancelled afterwards.
2. **One payment per address:** each address pays exactly one share, once, per pot. `pay(potId)` takes
   no amount, so nobody can pay too much or too little.
3. **The last payer pays the payee, atomically:** the payment that fills the last seat sends
   `share × seats` to the payee in the same transaction. If that transfer fails, the whole payment
   reverts, so a pot is never marked complete without the payee being paid.
4. **Per-payer refunds after the deadline:** if the pot isn't full by the deadline, nothing happens
   automatically. Each payer can call `refund(potId)` to withdraw their own share, whenever they like.
   Nobody can refund for someone else, and one payer who can't receive tokens doesn't block the others.
   The gas spent on approving and paying isn't refunded.
5. **No owner, no fees, no upgradeability:** no admin functions, no pausing by us, no proxy, no
   `selfdestruct`, no `delegatecall`.

A payer sends two transactions: `approve(SplitPot, share)` on tUSD8 (the app approves exactly one
share, never unlimited), then `pay(potId)`. The full design, including every way funds could get
stuck or be abused, is in [DESIGN.md](DESIGN.md).

**Never send tokens to the SplitPot contract directly.** They don't belong to any pot and can't be recovered.

## Deployment

| | |
|---|---|
| Network | QDay Aevum Testnet, chain ID `44005`, RPC `https://rpc-test.qday.info` |
| SplitPot | [`0xAFda5F1dd2fD797bE0b101756267Fa826CA410b2`](https://explorer-test.qday.info/address/0xAFda5F1dd2fD797bE0b101756267Fa826CA410b2) |
| Deploy block | `5290933` |
| Deploy tx | [`0xc6f0775275110497351ea649775688c9e7545a8c4d6f5e4bfe4ae621177bb9ea`](https://explorer-test.qday.info/tx/0xc6f0775275110497351ea649775688c9e7545a8c4d6f5e4bfe4ae621177bb9ea) |
| Source | [`contracts/src/SplitPot.sol` at `de327d9`](https://github.com/AmirHosseinNarimaniRad/splitpot/blob/de327d93ca71a03116304b6867e09c6f79ede9ed/contracts/src/SplitPot.sol) (the file hasn't changed since) |
| Token | tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483`, 6 decimals |

The source is [verified on the explorer](https://explorer-test.qday.info/address/0xAFda5F1dd2fD797bE0b101756267Fa826CA410b2?tab=contract)
(Blockscout, full match: solc 0.8.24, EVM `shanghai`, optimizer on with 200 runs, constructor argument
the tUSD8 address).

### Transactions on Aevum testnet

Every hash below was checked with `cast receipt` against `https://rpc-test.qday.info`.

**Sample pots** (created by `tools/e2e-flows.sh`, share 0.1 tUSD8):

| Pot | What happened | Transactions |
|---|---|---|
| #1 | 3 of 3 seats paid; the last payment sent 0.3 tUSD8 to the payee | create [`0xec57f6c4…`](https://explorer-test.qday.info/tx/0xec57f6c41bdee65a78f0251de70ea5859a836ce0b12acfdf3cdca49b17d30716); pay [`0x3e360447…`](https://explorer-test.qday.info/tx/0x3e3604472f2af6c86ac15bc79df1452c3a6dbf8c166ec132ad539b1ff9c7458e), [`0x77627854…`](https://explorer-test.qday.info/tx/0x77627854fb50f2abf358f64a0a54ab60f6150686db299c5d5aebbbf4fdeb501b), [`0x775cd5da…`](https://explorer-test.qday.info/tx/0x775cd5da3d3e61b3f80f1ccde5f6607720bc03479391a5606f41f33a10f6b4db) |
| #2 | 2 of 3 seats paid, expired, both payers refunded | create [`0x3717ec7d…`](https://explorer-test.qday.info/tx/0x3717ec7dc6253fc9fb43d3f24a21dfb717ac6faaa85c727b6872602be18b6a15); pay [`0x9f812eff…`](https://explorer-test.qday.info/tx/0x9f812effa8f7f834188ade6ca5c22bfe0b464ba7e8b50827e7c8eb43621a31d5), [`0x6b241af4…`](https://explorer-test.qday.info/tx/0x6b241af49e9af1dbfcaa1145107c784765a5e3676131ff86378895396d917f35); refund [`0x5154a97f…`](https://explorer-test.qday.info/tx/0x5154a97f8234ac734c88bf53ed57e7a557bd2dd11c8fae8f05a93ec001b542fc), [`0x8e434d0d…`](https://explorer-test.qday.info/tx/0x8e434d0d37f565a4e6cea94fcea5c652c2e87fadab059fdf31965c80d754c8d5) |
| #3 | Race for the last of 2 seats: one payment won, the other reverted | create [`0xbc103ef6…`](https://explorer-test.qday.info/tx/0xbc103ef69466c5086ee5b14554fd20aa2c8d53f9c38a55db5183f87eda1d7723); winning pay [`0x9034e352…`](https://explorer-test.qday.info/tx/0x9034e352d3adce8e75a18eadd48d96c746a8e22f0a997a27233578b33265b2ac); reverted pay [`0x428875ca…`](https://explorer-test.qday.info/tx/0x428875caafcdb4d015e5a1f8d16d76c0b37ba319094f7fed99f7d09ce26d4418) (status 0) |

**Through the live web app with MetaMask** (pot #5 "test2", 2 seats, share 0.0002 tUSD8, total
0.0004 tUSD8; the payee is account 1, which also paid a seat, as the rules allow):

| Step | Account | Transaction | What the chain shows |
|---|---|---|---|
| Create pot #5 | 1 | [`0x1c5bb4d9…`](https://explorer-test.qday.info/tx/0x1c5bb4d964a0f29cba6d4b3974c2abd36b865c860ab66043e189878f66085964) | block 5305851, `createPot` |
| Approve one share | 1 | [`0x433f0a7a…`](https://explorer-test.qday.info/tx/0x433f0a7a855af9fca291fd7a14473eece610bfe005006cd9fbf639108c6ee008) | block 5305873, allowance of exactly 0.0002 tUSD8 |
| Pay | 1 | [`0x1c42cdaf…`](https://explorer-test.qday.info/tx/0x1c42cdaf864dd498e7ab33f9cfcc9532e29d64c9c2f18ae45eaa020f162c249c) | block 5305902, 0.0002 tUSD8 into SplitPot |
| Approve one share | 2 | [`0xee4c8e6d…`](https://explorer-test.qday.info/tx/0xee4c8e6d26fb847ff8a7c084906dcaf753130fed057bc4102b6ebf0f662aa86e) | block 5306104, allowance of exactly 0.0002 tUSD8 |
| Pay, last seat | 2 | [`0x2cf69179…`](https://explorer-test.qday.info/tx/0x2cf691797ba1187c7645441cfa0a27a118249e521795c11282e6d1a901dade66) | block 5306120, 0.0002 tUSD8 into SplitPot and 0.0004 tUSD8 to the payee in the same transaction |

Afterwards `getPot(5)` reports Completed with 2 of 2 seats paid, `getPayers(5)` lists both accounts,
the payee's tUSD8 balance rose by exactly 0.0004 in block 5306120, and account 2's leftover allowance
is 0.

## Run it locally

You need [Node 22+](https://nodejs.org), [pnpm](https://pnpm.io/installation) 10 and
[Foundry](https://book.getfoundry.sh/getting-started/installation).

```bash
git clone --recursive https://github.com/AmirHosseinNarimaniRad/splitpot.git
cd splitpot
pnpm install --frozen-lockfile
make check            # build, Shanghai opcode check, unit + invariant + fork tests, typecheck
cp web/.env.example web/.env.local   # then fill in the values below
make dev              # http://localhost:3000
```

To point the web app at the live deployment, `web/.env.local` needs:

```
NEXT_PUBLIC_NETWORKS=aevum
NEXT_PUBLIC_SPLITPOT_AEVUM=0xAFda5F1dd2fD797bE0b101756267Fa826CA410b2
NEXT_PUBLIC_DEPLOY_BLOCK_AEVUM=5290933
NEXT_PUBLIC_SOURCE_COMMIT=de327d93ca71a03116304b6867e09c6f79ede9ed
NEXT_PUBLIC_REPO_URL=https://github.com/AmirHosseinNarimaniRad/splitpot
```

For a fully local run, `make anvil` + `make deploy-local` (mock tUSD8), or `make fork` +
`make deploy-fork` (a local copy of Aevum with the real tUSD8). `make help` lists every target.

## Tests

Counts from `make check` on 2026-12-09 (all passing):

| Kind | Count | Where |
|---|---|---|
| Unit | 39 | `contracts/test/SplitPot.t.sol`: 38 with IDs from U-01 to U-63, plus a constructor check (see below) |
| Fuzz | 2 (256 runs each) | same file, Z-1 and Z-2 |
| Invariant | 5 (128 runs × 250 calls) | `contracts/test/invariant/SplitPotInvariant.t.sol`, I-1 to I-5, plus 3 tests of the handler itself |
| Fork, against the real tUSD8 | 3 | `contracts/test/fork/SplitPotFork.t.sol`, F-1 to F-3 |

Unit test IDs are grouped by area, so the numbers have gaps on purpose: the tens digit is the area
(U-0x creating, U-1x paying, U-2x token failures, U-3x donations, U-4x refunds, U-5x reentrancy,
U-6x views) and the last digit counts within it. The full list is in [DESIGN.md](DESIGN.md#6-test-list).

The invariant handler creates pots, pays, refunds, warps time and donates tokens at random. The
invariants check that the contract always holds what it owes, that `totalHeld` matches the unsettled
pots, that a pot completes exactly when its seats are full, that every completed pot paid its payee
exactly once, and that every pay and refund moved exactly the expected tokens. `make test` and
`make test-fork` fail if no test matches, so they can't pass by running nothing. Every build checks
the bytecode for opcodes that Aevum's Shanghai EVM doesn't support.

## Limitations

- **Testnet only, unaudited.** Don't use it with real money.
- **The constructor accepts any ERC-20.** This deployment uses tUSD8, the only supported token. A
  fee-on-transfer or rebasing token would break the accounting, so don't deploy it with one.
- **A pot can be blocked with throwaway addresses.** There is no allowlist, so one person can fill all
  but one seat from many addresses, each paying a real share, and keep a real group from filling the
  pot until the deadline. Everyone's share stays locked in the contract until then. After the deadline
  each payer can withdraw their own share, as long as tUSD8 isn't paused and the payer isn't
  blacklisted; the gas they spent isn't refunded. Share the link only with people you trust, and see [DESIGN.md 5.10](DESIGN.md#510-many-addresses-strangers-and-spam-pots).
- **tUSD8 can pause, blacklist or be upgraded.** It's an upgradeable, pausable FiatToken. Its issuer
  can freeze every transfer (payments, payouts and refunds revert until the unpause), block transfers
  to or from a blacklisted address, or change the token's code. SplitPot can't prevent any of this.
- **Fork tests in CI run with `continue-on-error`,** because the public Aevum RPC is sometimes down. A
  green CI tick therefore doesn't prove they passed; check the step's log.

## Who built what

- **Namak** ([AmirHosseinNarimaniRad](https://github.com/AmirHosseinNarimaniRad)): the SplitPot
  contract with its unit, fuzz and fork tests, the web app, and the docs.
- **[iStormrage](https://github.com/iStormrage)**: an independent code review of the contract and
  the design (a review by a teammate, not a professional security audit), the invariant tests, the Aevum deployment and the on-chain test flows.

The project was built with AI assistance: both of us worked with AI coding agents, and the contract,
its unit tests and the web app were written with Claude Code. The git history shows who committed each change.

## Credits and license

MIT. See [LICENSE](LICENSE). Copyright (c) 2026 PQA Labs (Aevum Starter Kit) and SplitPot contributors.

SplitPot is based on [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit) by PQA Labs (MIT),
commit `e87bcff`. This repository keeps the kit's git history, and every file adapted from it names its
original path in a header comment. Third-party licenses are listed in [NOTICE.md](NOTICE.md).
