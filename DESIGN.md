# SplitPot: design

SplitPot is a group checkout on QDay Aevum testnet (chain `44005`). One person creates a
pot: who gets paid, the share each person pays in tUSD8, how many seats, and a deadline.
Each address pays one share. The payment that fills the last seat sends the full total to the
payee in the same transaction. If the deadline passes before every seat is filled, nothing happens
automatically: each payer can withdraw their own share.

---

## 1. Rules and scope

**The rules:**

1. The payee, the share, the number of seats and the deadline are fixed when the pot is created.
   Nothing can be edited afterwards.
2. Each address pays exactly one share, exactly once, per pot.
3. The payment that fills the last seat sends `share × seats` to the payee in the same transaction.
4. If the deadline passes before the pot is full, nothing happens automatically: each payer can
   withdraw their own share. Nobody can withdraw for anyone else.
5. There is no owner or admin, no fees, no pausing by us, no upgradeability, no gasless mode and
   no AI features.
6. The contract targets the Shanghai EVM: `evm_version = "shanghai"`, and `tools/check-shanghai.mjs`
   runs on every build.
7. State-changing functions contain no loops. Views may loop over a pot's payers, which are capped
   at `MAX_SEATS`.

**Out of scope:** allowlists of payers, partial payments, editing or cancelling a pot,
EIP-2612 `permit` and EIP-3009 flows, a relayer, a backend database, and tokens other than tUSD8
on Aevum.

---

## 2. The token we depend on: tUSD8

Read from Aevum testnet on 2026-12-05 (read-only calls to `0x456569838f1d43009A91ebA4263147Afd7233483`):

| Property | Value | What it means for us |
|---|---|---|
| `name` / `version` / `decimals` | `tUSD8` / `2` / `6` | USDC-style FiatToken v2. 1 tUSD8 is `1_000_000` base units. |
| Proxy | ZeppelinOS-style proxy, implementation `0xd6be…7597` | **The issuer can upgrade the token.** We have to trust them. |
| `paused()` | `false`, with a `pauser` role | **The issuer can freeze every transfer**, including ours. |
| `isBlacklisted(address)` | exists, with a `blacklister` role | **Transfers to or from a blacklisted address revert.** |
| Transfer hooks | none (plain ERC-20, no ERC-777-style callbacks) | Reentrancy through the token isn't possible today, but we still guard against it (see 5.6). |
| Fee on transfer | none | `share` sent in means exactly `share` received. |

SplitPot can't control any of these. The design makes sure each one either reverts cleanly or
leaves every payer able to get their own share back once the token works again.

---

## 3. Contract

One contract, [`contracts/src/SplitPot.sol`](contracts/src/SplitPot.sol), holds every pot (a singleton,
not a factory). This makes it cheaper to create a pot, gives the web app one address to read, and
means one deployment to review.

### 3.1 Storage

```solidity
IERC20 public immutable token;          // tUSD8 on Aevum; MockUSD8 on a local anvil chain

uint32 public constant MIN_SEATS = 2;
uint32 public constant MAX_SEATS = 100;
uint64 public constant MIN_DURATION = 10 minutes;
uint64 public constant MAX_DURATION = 30 days;
uint256 public constant MAX_TITLE_BYTES = 64;

struct Pot {
    address payee;      // slot 0
    uint64  deadline;   // slot 0 (unix seconds)
    uint32  seats;      // slot 0
    uint128 share;      // slot 1 (token base units)
    bool    completed;  // slot 1
    string  title;      // at most MAX_TITLE_BYTES
    address[] payers;   // in payment order; at most `seats` entries
}

uint256 public potCount;                                   // pot ids are 1..potCount; 0 is never a pot
uint256 public totalHeld;                                  // what the contract owes: paid in, not yet paid out or refunded
mapping(uint256 potId => Pot) private _pots;
mapping(uint256 potId => mapping(address => bool)) public hasPaid;
mapping(uint256 potId => mapping(address => bool)) public hasRefunded;
```

- **Title and payers are stored on-chain,** so the Pot page reads everything from views and never
  scans events.
- **The payer list is capped by `seats`.** Each payment appends one entry, and the pot closes the
  moment the list reaches `seats`. Refunded payers stay in the list; `hasRefunded` marks them.
- **The paid count is `payers.length`,** so there's no separate counter that could drift out of sync.
- `totalHeld` is used only for accounting and tests. No decision in the contract ever depends on
  `token.balanceOf(address(this))`, so tokens sent to the contract directly can't change its behavior.

### 3.2 States

There are three states. `stateOf(potId)` works out which one applies from storage and `block.timestamp`.

| State | Condition | Allowed |
|---|---|---|
| `Open` | `!completed && block.timestamp < deadline` | `pay` |
| `Completed` | `completed` (set by the payment that fills the last seat) | nothing; the money is already with the payee |
| `Expired` | `!completed && block.timestamp >= deadline` | `refund`, once for each address that paid |

A pot that doesn't exist (`potId == 0 || potId > potCount`) makes every function, views included,
revert with `PotNotFound`.

```
            pay (seat < last)
              ┌────┐
              ▼    │
create ──▶  Open ──┘ ── pay (last seat) ──▶ Completed   (final)
              │
              └── block.timestamp >= deadline ──▶ Expired ── refund (each payer, once)
```

`Completed` and `Expired` can't both happen, and neither leads anywhere else. Once a pot is
`Completed` the deadline no longer matters. An `Expired` pot can never become `Completed`.

### 3.3 Functions

```solidity
function createPot(address payee, uint128 share, uint32 seats, uint64 deadline, string calldata title)
    external returns (uint256 potId);
```

- Reverts `InvalidPayee` if `payee` is `address(0)`, `address(this)` or `address(token)`. A pot paying
  any of those could never complete, or its money would be lost.
- Reverts `InvalidShare` if `share == 0`.
- Reverts `InvalidSeats` unless `MIN_SEATS <= seats <= MAX_SEATS`.
- Reverts `InvalidDeadline` unless `now + MIN_DURATION <= deadline <= now + MAX_DURATION`.
- Reverts `TitleTooLong` if `bytes(title).length > MAX_TITLE_BYTES`. An empty title is allowed.
- `potId = ++potCount`. Stores the pot, title included, and emits `PotCreated`. Creating a pot
  doesn't move any tokens.
- The total `uint256(share) * seats` can't overflow: it's at most 2^128 × 100.
- The payee may also pay into the pot, which is harmless. The creator isn't stored; they're only
  recorded in the event.

```solidity
function pay(uint256 potId) external nonReentrant;
```

- Checks: the pot exists, its state is `Open`, and `!hasPaid[potId][msg.sender]`.
- Effects, all before any token call: `hasPaid = true`, push `msg.sender` to `payers`,
  `totalHeld += share`, emit `Paid`. If `payers.length == seats`, also `completed = true`,
  `totalHeld -= total`, emit `Completed`.
- Interactions: `token.safeTransferFrom(msg.sender, address(this), share)`. If the pot just completed,
  then `token.safeTransfer(payee, total)` follows in the same transaction.
- It only ever takes tokens from `msg.sender`. There's no `from` parameter, so nobody can spend
  someone else's approval.
- It takes no amount parameter. The share is fixed, so a payer can't pay too much or too little.

```solidity
function refund(uint256 potId) external nonReentrant;
```

- Checks: the pot exists, its state is `Expired`, `hasPaid[potId][msg.sender]` (otherwise `NotPayer`),
  and `!hasRefunded[potId][msg.sender]` (otherwise `AlreadyRefunded`).
- Effects: `hasRefunded = true`, `totalHeld -= share`, emit `Refunded`.
- Interactions: `token.safeTransfer(msg.sender, share)`.
- Refunds have no deadline. A share waits in the contract until its payer withdraws it.

**Views:**

```solidity
function getPot(uint256 potId) external view returns (PotView memory);
// PotView: payee, share, seats, deadline, paidCount, completed, state, total, title

function getPayers(uint256 potId) external view returns (address[] memory payers, bool[] memory refunded);
// payers in payment order; refunded[i] is hasRefunded for payers[i]; at most MAX_SEATS entries

function stateOf(uint256 potId) public view returns (State);
```

These come on top of the public `hasPaid`, `hasRefunded`, `potCount`, `totalHeld`, `token` and the limit
constants. Two calls, `getPot` and `getPayers`, give the Pot page everything it shows.

There's no `receive()` or `fallback()`, so sending tQDAY to the contract reverts. There's no
`selfdestruct`, no `delegatecall`, no proxy and no owner.

### 3.4 Events and errors

```solidity
event PotCreated(uint256 indexed potId, address indexed creator, address indexed payee,
                 uint256 share, uint32 seats, uint64 deadline, string title);
event Paid(uint256 indexed potId, address indexed payer, uint32 paidCount);
event Completed(uint256 indexed potId, address indexed payee, uint256 total);
event Refunded(uint256 indexed potId, address indexed payer, uint256 amount);

error ZeroToken();                   // constructor
error PotNotFound(uint256 potId);
error InvalidPayee();
error InvalidShare();
error InvalidSeats();
error InvalidDeadline();
error TitleTooLong();
error NotOpen(uint256 potId);        // completed, or block.timestamp >= deadline
error AlreadyPaid(uint256 potId);
error NotExpired(uint256 potId);     // still open, or completed
error NotPayer(uint256 potId);
error AlreadyRefunded(uint256 potId);
```

Events aren't needed to show a pot. They're for the transaction receipt (`PotCreated` gives the
new id) and for the optional My pots list (5.13).

### 3.5 Dependencies

- OpenZeppelin v5.1.0: `IERC20`, `SafeERC20` and `ReentrancyGuard` (the storage-based one).
  **Not `ReentrancyGuardTransient`**: it uses `TSTORE`/`TLOAD`, which Shanghai doesn't have.
- Solidity `0.8.24` and `evm_version = "shanghai"`.

---

## 4. Payment flow

A payer sends two transactions and pays the gas for both in tQDAY:

```
payer ── approve(SplitPot, share) ──▶ tUSD8        (only exactly one share, never unlimited)
payer ── pay(potId) ─────────────────▶ SplitPot ── transferFrom(payer → SplitPot, share)
                                           └─ if this filled the last seat:
                                              transfer(SplitPot → payee, share × seats)
```

After the deadline, if the pot isn't full:

```
payer ── refund(potId) ──▶ SplitPot ── transfer(SplitPot → payer, share)
```

---

## 5. How funds could get stuck or be abused

Each item below says what happens and how we handle it, and the test IDs after it point to section 6.

### 5.1 The transfer to the payee fails

- **Causes:** the payee is blacklisted on tUSD8 (before creation or afterwards), or tUSD8 is paused.
  A zero, self or token payee can't happen because `createPot` rejects them.
- **What happens:** the last payment reverts as a whole, including the payer's `transferFrom`, the
  push to `payers` and every other state change. The pot stays at `seats − 1` and `Open`, and nobody
  can complete it while the cause lasts. If the payee is still blocked at the deadline, the pot becomes
  `Expired`, and each payer can withdraw their own share.
- **Why not let the payee pull the money instead:** rule 3 requires the payout in the same transaction.
  An atomic payout also means a pot is never marked `Completed` without the payee being paid.
- **In the UI:** the Create page calls `isBlacklisted(payee)` on tUSD8 and refuses a blacklisted payee.
  The Pot page simulates `pay` before sending, so the last payer sees the revert reason instead of
  losing gas. This check lives only in the UI, because `isBlacklisted` isn't part of ERC-20 and the
  contract stays token-agnostic.
- Tests: U-20, U-21, F-3.

### 5.2 tUSD8 is paused or upgraded by its issuer

- **Paused:** `pay`, the payout and `refund` all revert while it lasts. No balance or flag
  changes, and everything works again after the unpause. If the pause outlasts a pot's deadline,
  that pot can only expire, and each payer can withdraw their own share after the unpause.
- **Upgraded:** the issuer could change how the token behaves, for example by adding fees or
  freezing our contract. That's a trust assumption we can't remove. It's documented on the About page.
- Tests: U-22.

### 5.3 One payer can't receive tokens

- If a payer is blacklisted after paying, only their own `refund` reverts. Refunds are per address,
  with no loop over payers, so nobody else is blocked. Their share stays held until they're
  unblacklisted, and `totalHeld` still counts it.
- Tests: U-23.

### 5.4 Tokens sent straight to the contract

- A plain `tUSD8.transfer(SplitPot, x)` doesn't belong to any pot. With no admin there's no
  function to recover it, and no rightful owner to send it to, so **it's stuck forever**.
- Since the contract never reads `balanceOf`, such a donation can't change any pot's state,
  complete a pot early or cover a payer's share.
- Other ERC-20 tokens sent to the contract are stuck the same way. Native tQDAY can't be sent at all,
  because there's no `receive` or `fallback`.
- **In the UI:** the contract address is never shown as a payment address. The About page says:
  "Never send tokens to the SplitPot contract directly. They can't be recovered."
- Tests: U-30, U-31, I-1.

### 5.5 The exact deadline boundary

- `pay` requires `block.timestamp < deadline`, and `refund` requires `block.timestamp >= deadline`.
  The two conditions don't overlap and leave no gap.
- **At exactly `block.timestamp == deadline` the pot is `Expired`:** `pay` reverts with `NotOpen` and
  `refund` works. A last payment mined at that second fails, costs only gas, and takes no tokens.
- Validators can shift a timestamp by a few seconds. The rule stays consistent anyway, because one
  transaction sees one timestamp.
- **In the UI:** the countdown is computed from the latest block's timestamp, not the user's clock.
  Paying is disabled when less than 60 seconds remain, with a warning.
- Tests: U-06, U-07, U-12, U-13, U-14, U-40, U-41, U-63.

### 5.6 Reentrancy

- tUSD8 has no callbacks, so it can't reenter today.
- Defence in depth:
  - Checks-effects-interactions everywhere: every flag, the payer list and `totalHeld` are updated
    before any token call.
  - `nonReentrant` on `pay` and `refund`.
- `createPot` moves no tokens and makes no external calls, so reentering it changes nothing that
  belongs to an existing pot.
- Tests U-50 and U-51 use a malicious mock token that calls back into `pay` or `refund` during
  `transferFrom` or `transfer`. Both expect the outer call to revert with `ReentrancyGuardReentrantCall`
  and no state to change.

### 5.7 Double payment, double refund, refunding others

- `hasPaid` stops a second payment from the same address in the same pot.
- `hasRefunded` stops a second refund.
- `refund` only ever pays `msg.sender`, and only if they paid.
- A pot that has been refunded is `Expired` forever, so its payers can't pay into it again.
- Tests: U-11, U-43, U-44, U-45, U-46.

### 5.8 Racing for the last seat

- Two payers send `pay` for the last seat at the same time. The first one mined completes the pot.
  The second one reverts with `NotOpen`, and only its gas is spent, because its `transferFrom` never
  happens.
- If the loser had approved one share, that allowance stays on tUSD8. The UI shows "You have an
  unused approval" and offers `approve(SplitPot, 0)`.
- Tests: U-15.

### 5.9 Approvals

- The UI always approves exactly one share, never `type(uint256).max`.
- `pay` pulls only from `msg.sender`, so an allowance someone leaves behind can't be spent by
  anyone else through SplitPot.

### 5.10 Many addresses, strangers and spam pots

- **One person, many addresses:** someone can fill several seats from different addresses. We can't
  stop that without an allowlist, which the rules exclude. Filling *every* seat only gets the payee
  paid, but it isn't harmless: by filling all but one seat with throwaway addresses, one person can
  keep the real group from completing the pot until the deadline. They pay a real share for each seat,
  and nobody loses money, because every payer, the real ones included, can refund after the deadline.
  The pot itself is spoiled, though, and the group has to start a new one. The UI tells people to
  share a pot's link only with the group that should pay into it.
- **Strangers:** any address can pay into a public pot. The Pot page lists every payer from `getPayers`.
- **Spam or phishing pots:** anyone can create a pot with a misleading title. The UI shows the title as
  plain text (React escapes it), always shows the full payee address with an explorer link, and says
  "Check the payee address with the person who sent you this link."
- **Long titles:** limited to 64 bytes on-chain, which also bounds the storage a pot can take. The UI
  limits input to 64 bytes and trims it.
- Tests: U-03, U-16.

### 5.11 Arithmetic and parameters

- There's no division, so there's no rounding. The total is `uint256(share) * seats`.
- Zero share, fewer than 2 seats, more than 100 seats, a deadline less than 10 minutes away or more
  than 30 days away: all rejected at creation.
- `MAX_DURATION` caps how long a pot can lock money that never fills. With a typo like a year from
  now, payers would otherwise wait a year for their refund.
- Tests: U-01 to U-07, Z-1.

### 5.12 Gas, denial of service and front-running

- No state-changing function loops. `pay` appends one entry to `payers`, and `refund` touches only the
  caller's flags. A big pot can't run out of gas.
- The only loop is in the `getPayers` view, over at most `MAX_SEATS` (100) payers. That's cheap
  for an `eth_call`, and no transaction ever runs it.
- Pot ids are sequential. Front-running `createPot` only changes which id you get, and the UI reads
  the id from the `PotCreated` event in the receipt instead of predicting it.
- `pay` has no price argument to front-run, because the share is fixed at creation.
- Tests: U-62.

### 5.13 Reading events

- Showing a pot never depends on events: `getPot` and `getPayers` give all of it.
- **My pots** is the only feature that scans events (`PotCreated` by `creator`, `Paid` by `payer`).
  Aevum's `eth_getLogs` covers at most 1,000 blocks per call, so it reads in chunks from the deploy
  block with `getLogsChunked`. It's optional: **if it's slow or at risk, it's the first thing to cut.**
  Without it, pots are reached by their link.

---

## 6. Test list

Foundry tests in [`contracts/test`](contracts/test). Unit tests use `MockFiatToken`, a test-only token
that reproduces tUSD8's `pause` and `blacklist`, plus `ReentrantToken` for the reentrancy tests.
Fork tests use the real tUSD8 on `make fork`.

### Creating a pot (`U-0x`)

| ID | Test |
|---|---|
| — | The constructor rejects a zero token address |
| U-01 | A valid pot stores its parameters and title, ids start at 1, and `PotCreated` has the right fields |
| U-02 | Payee `address(0)`, `address(this)` and `address(token)` each revert `InvalidPayee` |
| U-03 | A 64-byte title works; 65 bytes reverts `TitleTooLong`; an empty title works |
| U-04 | `share == 0` reverts `InvalidShare` |
| U-05 | `seats` of 0, 1 and 101 revert; 2 and 100 work |
| U-06 | A deadline at `now + MIN_DURATION - 1`, now, or in the past reverts; exactly `now + MIN_DURATION` works |
| U-07 | A deadline at `now + MAX_DURATION + 1` reverts; exactly `now + MAX_DURATION` works |
| U-08 | Creating a pot moves no tokens, and `totalHeld` is unchanged |
| U-09 | `pay`, `refund`, `getPot`, `stateOf` and `getPayers` revert `PotNotFound` for ids 0 and `potCount + 1` |

### Paying (`U-1x`)

| ID | Test |
|---|---|
| U-10 | A payment pulls exactly `share`, sets `hasPaid`, adds the payer, emits `Paid` and raises `totalHeld` |
| U-11 | A second payment from the same address reverts `AlreadyPaid` |
| U-12 | Paying at `deadline - 1` works |
| U-13 | Paying at exactly `deadline` reverts `NotOpen`, and the state is `Expired` |
| U-14 | Paying at `deadline + 1` reverts `NotOpen` |
| U-15 | Paying after the pot is completed reverts `NotOpen`, and the late payer loses no tokens |
| U-16 | The payee can pay into their own pot |
| U-17 | The last payment sends `share × seats` to the payee in the same transaction, emits `Paid` then `Completed`, and leaves the contract's holding for that pot at 0 |
| U-18 | Not enough allowance or balance reverts, and the state is unchanged |
| U-19 | Two pots don't affect each other: the same address pays both, and completing one leaves the other unchanged |

### Token failures (`U-2x`)

| ID | Test |
|---|---|
| U-20 | Payee blacklisted before the last payment: the last `pay` reverts, the count stays `seats − 1`, and the payer keeps their tokens |
| U-21 | The same pot after the deadline: each payer can withdraw their own share |
| U-22 | Token paused: `pay` and `refund` revert. After the unpause, a refund on an expired pot works, and paying an open pot works |
| U-23 | One payer blacklisted: their refund reverts, the others' refunds still work, and theirs works after unblacklisting |

### Donations (`U-3x`)

| ID | Test |
|---|---|
| U-30 | tUSD8 sent straight to the contract doesn't change the paid count, `stateOf`, `totalHeld` or any refund amount, and doesn't complete a pot |
| U-31 | Sending native tQDAY to the contract reverts |

### Refunds (`U-4x`)

| ID | Test |
|---|---|
| U-40 | A refund at `deadline - 1` reverts `NotExpired` |
| U-41 | A refund at exactly `deadline` works |
| U-42 | A refund on a completed pot reverts `NotExpired`, even after the deadline |
| U-43 | A second refund reverts `AlreadyRefunded` |
| U-44 | A refund by an address that didn't pay reverts `NotPayer` |
| U-45 | A refund returns exactly `share` to `msg.sender`, emits `Refunded` and lowers `totalHeld` |
| U-46 | A refunded payer can't pay into the same pot again |

### Reentrancy (`U-5x`)

| ID | Test |
|---|---|
| U-50 | A malicious token that calls back into `pay` during `transferFrom` makes the outer call revert, and nothing changes |
| U-51 | A malicious token that calls back into `refund` during `transfer` makes the outer call revert, and no double refund is possible |

### Views and stored payers (`U-6x`)

| ID | Test |
|---|---|
| U-60 | `getPayers` returns payers in payment order with their refund flags. A refund keeps the payer in the list and flips their flag |
| U-61 | A new pot has empty `payers` and `refunded` arrays |
| U-62 | A 100-seat pot fills with 100 payers, the payee gets the total, the list has exactly 100 entries, and a 101st payment reverts |
| U-63 | `stateOf` and `getPot().state` are `Open` at `deadline - 1` and `Expired` at `deadline` |

### Fuzz tests (`Z-x`)

| ID | Test |
|---|---|
| Z-1 | For any valid `share`, `seats` and duration: filling every seat pays the payee exactly `share × seats`, and the contract holds nothing afterwards |
| Z-2 | For any number of payers below `seats` and any time after the deadline: each payer gets exactly `share` back, and the contract holds nothing afterwards |

### Invariants (`I-x`)

A handler randomly creates pots, pays, refunds, warps time and donates tokens.

| ID | Invariant |
|---|---|
| I-1 | `token.balanceOf(SplitPot) >= totalHeld`, so the contract always holds what it owes |
| I-2 | `totalHeld` equals, over every pot that isn't completed, `share × (payers − refunded payers)` |
| I-3 | For every pot, `payers.length <= seats`, and `completed` is true exactly when `payers.length == seats` |
| I-4 | Every completed pot paid its payee exactly `share × seats`, once |

### Fork tests against the real tUSD8 (`F-x`)

| ID | Test |
|---|---|
| F-1 | Create, fill with 3 payers, and check the payee's tUSD8 balance |
| F-2 | Create, 2 of 3 seats paid, warp past the deadline, both payers refunded |
| F-3 | Impersonate tUSD8's blacklister on the fork and blacklist the payee: the last payment reverts, and the refunds work after the deadline |

### Build and manual checks

- `make check`: build, Shanghai opcode check, unit and fork tests, typecheck. Then `pnpm build`,
  the same as CI.
- Manual end-to-end run on `make fork`, then on Aevum testnet with 3 test wallets: create, pay,
  complete; create, let it expire, refund; the last-seat race in two browser windows.

---

## 7. Web screens

The Next.js app keeps the starter kit's wagmi and RainbowKit setup. Every date is shown in UTC as
ISO 8601 (`2026-12-09 18:00 UTC`) next to a relative countdown.

1. **Home (`/`)**
   - One paragraph on what SplitPot does.
   - Connect wallet, and a network check (Aevum testnet only in production).
   - The wallet's tUSD8 and tQDAY balances, using the kit's setup checker, with faucet links.
   - Buttons for "Create a pot" and, if built, "My pots".
2. **Create (`/create`)**
   - **Fields:**
     - payee address, validated as a checksummed address and checked against `isBlacklisted`.
       The UI refuses the zero, contract and token addresses.
     - share in tUSD8, with 6 decimals
     - seats, 2 to 100
     - deadline, between 10 minutes and 30 days from now, entered and shown in UTC
     - title, up to 64 bytes
   - Shows a live summary: "N people pay X tUSD8 each. Y tUSD8 goes to <payee> when the last seat is
     paid. If it isn't full by <deadline>, each payer can withdraw their own share."
   - After the transaction, it reads the new id from the `PotCreated` event in the receipt and opens
     `/pot/<id>`.
3. **Pot (`/pot/[id]`)**, read entirely from `getPot`, `getPayers`, `hasPaid` and the token's
   `allowance` and `balanceOf`, with no event scanning:
   - **Header:** title, a status badge (Open, Completed or Expired), progress `paidCount / seats`,
     share, total, the full payee address with an explorer link, and the deadline with a countdown
     from the block timestamp.
   - **Actions** depend on the state and the wallet:
     - *Open, not paid:* "Approve 1 share" then "Pay". Disabled when the balance is too low,
       when already paid, or with less than 60 seconds left.
     - *Open, paid:* "You've paid. Waiting for N more."
     - *Completed:* "Paid to <payee>".
     - *Expired, paid, not refunded:* "Withdraw my share".
     - *Expired, refunded:* "Refunded".
     - *Unused approval:* offer to set the allowance back to 0.
   - **Payers:** the list from `getPayers`, in payment order, with a "refunded" tag where it applies.
   - **Share:** a "Copy link" button and a warning to check the payee address.
   - **Errors:** every revert is turned into plain English (`web/src/lib/errors.ts`). Each
     transaction is simulated before it's sent.
4. **My pots (`/pots`), optional** (see 5.13)
   - Pots the wallet created (`PotCreated` by `creator`) and pots it paid into (`Paid` by `payer`),
     read in 1,000-block chunks from the deploy block, with each pot's current state from `getPot`.
5. **About (`/about`)**
   - The rules and the trust assumptions: tUSD8 can be paused, blacklisted or upgraded by its issuer,
     and tokens sent directly to the contract are lost.
   - The contract address, a link to the exact source commit, and the credits and licenses.

The app has no server-side routes and no secrets.

---

## 8. What we reuse from the starter kit, and how we credit it

The kit is MIT, © 2026 PQA Labs, `qday-io/aevum-starter-kit` at commit `e87bcff`. This repository keeps
the kit's git history, so its commits keep PQA Labs as author.

| Kit file | What we do with it |
|---|---|
| `contracts/foundry.toml` | Kept as is (Shanghai, solc 0.8.24, remappings) |
| `contracts/lib/*` (forge-std v1.9.6, OpenZeppelin v5.1.0) | Kept as git submodules |
| `contracts/src/mocks/MockUSD8.sol` | Kept for local anvil. Tests add `MockFiatToken` (pause and blacklist) and `ReentrantToken` |
| `contracts/script/Deploy.s.sol` | Adapted: deploys `SplitPot(tUSD8)`, or `MockUSD8` + `SplitPot` on anvil |
| `contracts/src/Checkout.sol`, `test/Checkout.t.sol`, `test/Signing.sol`, `test/fork/AevumFork.t.sol` | Removed; replaced by SplitPot's contract and tests |
| `tools/check-shanghai.mjs` | Kept as is |
| `Makefile` | Kept. The `deploy-*` and `mint` targets are adapted to SplitPot |
| `.github/workflows/ci.yml` | Kept. Each action will be pinned to a commit SHA |
| `packages/aevum` | `chain.ts`, `logs.ts` and `anvil.ts` kept. `contracts.ts` now holds the SplitPot ABI. `eip3009.ts` removed |
| `web/src/app/providers.tsx`, `layout.tsx`, `page.tsx`, `lib/wagmi.ts`, `lib/network.tsx`, `lib/env.ts`, `lib/errors.ts`, `components/*`, `globals.css` | Kept as the app's plumbing. Renamed, with SplitPot's errors and env names |
| `web/src/app/{checkout,receipts,activity,docs}`, `api/relay`, `lib/order.ts` | Removed. `short()` moved to `lib/format.ts` |
| `examples/` | Removed |
| `package.json` overrides | Kept, with `ws` raised to `^8.23.0` and `next` at 16.4.5 |

**Credit, as the MIT license and the kit's README ask:**

1. **`LICENSE`:** MIT, keeping the kit's copyright line and adding ours:
   `Copyright (c) 2026 PQA Labs (Aevum Starter Kit)` and `Copyright (c) 2026 SplitPot contributors`.
2. **`README.md`:** an early line reading "Based on Aevum Starter Kit (MIT, PQA Labs), commit `e87bcff`."
3. **`NOTICE.md`:** the kit itself, then the third-party libraries and packages with their licenses.
4. **File headers:** each file adapted from the kit starts with
   `// Adapted from Aevum Starter Kit (MIT, PQA Labs), <original path> at e87bcff.`
5. **Submodules** keep their own LICENSE files untouched.
