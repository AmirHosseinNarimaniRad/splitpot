# DoraHacks submission: ready-to-paste fields

Fill in the two placeholders (LIVE_URL_TBD, VIDEO_URL_TBD) before pasting. Nothing here has been submitted.

## Project name

SplitPot

## Tagline

Everyone pays their own share; the payee is paid the moment the pot is full, and everyone gets their money back if it isn't.

## Short description

SplitPot is a group checkout on QDay Aevum testnet. One person creates a pot with a payee, a share,
a number of seats and a deadline. Each address pays one share in tUSD8, and the payment that fills
the last seat sends the full total to the payee in the same transaction. If the pot isn't full by the
deadline, each payer withdraws their own share. No owner, no fees, no upgrades.

## Long description

Splitting a bill usually means one person pays the whole thing and then chases everyone else for
their part. SplitPot turns that around. A pot fixes four things at creation: who gets paid, how much
each person owes, how many people pay, and by when. Nothing can be edited afterwards.

Each address pays exactly one share, once. The app approves exactly one share (never an unlimited
allowance), simulates every transaction before sending it, and counts down from the latest block's
time rather than the user's clock. The payment that fills the last seat also sends `share × seats` to
the payee in the same transaction, so a pot is never marked complete without the payee being paid,
and there is no claim step and no middleman holding the money. If the deadline passes first, every
payer calls `refund` for their own share; nobody can refund for someone else, and one payer who can't
receive tokens doesn't block the others.

The contract has no owner, admin key, fee, pause or upgrade path, and no loops in any state-changing
function. It is covered by 39 unit tests, 2 fuzz tests, 5 invariants run on random sequences of
creates, payments, refunds, time jumps and donations, and 3 fork tests against the real tUSD8. On
Aevum testnet we ran three flows end to end: a completed pot, an expired pot with both payers
refunded, and a race for the last seat where the losing payment reverted cleanly. The source is
verified on the Aevum explorer.

## Tech stack

- Solidity 0.8.24, Shanghai EVM, OpenZeppelin v5.1.0 (`SafeERC20`, `ReentrancyGuard`)
- Foundry: unit, fuzz, invariant and fork tests, deploy script with a Foundry keystore
- Next.js 16, React 19, wagmi 2, viem 2, RainbowKit
- QDay Aevum testnet (chain 44005), tUSD8 (6 decimals), Blockscout explorer
- Built on the Aevum Starter Kit (MIT, PQA Labs)

## What is on-chain

Everything that matters. Each pot's payee, share, seats, deadline, title and ordered payer list are
stored in the SplitPot contract, and the web app reads a pot from two view calls (`getPot`,
`getPayers`) with no backend and no database. Payments, the payout to the payee and refunds are
tUSD8 transfers made by the contract. Only the optional "My pots" list scans events, in 1,000-block
chunks from the deploy block.

## Deployment

- Chain: QDay Aevum Testnet, chain ID 44005
- SplitPot: `0xAFda5F1dd2fD797bE0b101756267Fa826CA410b2`, verified:
  https://explorer-test.qday.info/address/0xAFda5F1dd2fD797bE0b101756267Fa826CA410b2
- Deploy block 5290933, deploy tx `0xc6f0775275110497351ea649775688c9e7545a8c4d6f5e4bfe4ae621177bb9ea`
- Token: tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483`

## Links

- Live app: LIVE_URL_TBD
- Repository: https://github.com/AmirHosseinNarimaniRad/splitpot
- Demo video: VIDEO_URL_TBD

## Team

- **Namak** (GitHub: AmirHosseinNarimaniRad): the SplitPot contract with its unit, fuzz and fork
  tests, the web app, and the docs.
- **iStormrage** (GitHub: iStormrage): an independent review of the contract and the design, the
  invariant tests, the Aevum deployment and the on-chain test flows.

Built with AI assistance: both of us worked with AI coding agents, and the contract, its unit tests
and the web app were written with Claude Code.

## Credit

Based on the Aevum Starter Kit by PQA Labs (MIT), commit `e87bcff`
(https://github.com/qday-io/aevum-starter-kit). We kept the kit's git history, its Foundry setup,
Shanghai opcode check, Makefile, CI workflow, chain config and the web app's wallet plumbing, and
replaced its Checkout example with SplitPot. The kit's copyright is in `LICENSE`; details are in
`NOTICE.md`.

## Honest limitations

- Testnet only and unaudited.
- The constructor accepts any ERC-20; this deployment uses tUSD8, the only supported token.
- With no allowlist, one person can fill all but one seat with throwaway addresses and keep a real
  group from completing a pot until the deadline. Nobody loses money (everyone can refund), but the
  pot is spoiled.
- tUSD8 is an upgradeable, pausable FiatToken: its issuer can pause transfers, blacklist addresses or
  change the token's code, and SplitPot can't prevent that.
- Fork tests in CI run with `continue-on-error` because the public RPC is sometimes down, so a green
  tick alone doesn't prove they passed.
