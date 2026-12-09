# SplitPot: 3-minute demo script

Live app: https://splitpot-pi.vercel.app/. Network: Aevum testnet (chain 44005). Wallet: MetaMask with account 1
(`0xf86BBA4ACd745F9921444377BB02C6d0680Ef8D6`) and account 2 (`0x5f87701edfe681d1b8DF41d2B8a6651688DFF3B0`).

**Pots to use** (all checked on-chain on 2026-12-09):

| Pot | State | Use it for |
|---|---|---|
| `/pot/5` "test2" | Completed: 2 of 2 seats, share 0.0002 tUSD8, 0.0004 tUSD8 paid to the payee | The atomic payout. Its last payment is [`0x2cf69179…`](https://explorer-test.qday.info/tx/0x2cf691797ba1187c7645441cfa0a27a118249e521795c11282e6d1a901dade66): 0.0002 tUSD8 from account 2 into SplitPot, then 0.0004 tUSD8 from SplitPot to the payee, in one transaction. |
| `/pot/4` "test" | Open until **2026-12-10 18:00 UTC**; 1 of 3 seats paid (account 1), share 0.0001 tUSD8 | A live refund: after the deadline it turns Expired and account 1 can click "Withdraw my share". |
| `/pot/2` | Expired: 2 of 3 seats paid, both payers refunded | A finished refund, if you record before pot 4 expires. |

**Before recording**

- Record after 2026-12-10 18:00 UTC if you want the live refund from pot 4; otherwise show pot 2.
- Optional, for a live payment on camera: create a fresh 2-seat pot with a tiny share (for example
  0.0002 tUSD8) and a deadline at least 20 minutes out, and pay it once from account 1, so only the
  last seat is left. Without it, show pot 5, which already went through exactly that.
- Have these tabs open: `/`, `/create`, `/pot/5`, `/pot/4`, `/pot/2`, `/about`, the explorer page of
  tx `0x2cf69179…` above, and the README on GitHub.
- MetaMask on Aevum testnet. Browser zoom 125% so the text is readable.

| Time | Beat | On screen | Say (roughly) |
|---|---|---|---|
| 0:00–0:20 | Problem | Home page `/`. | "Splitting a bill means one person pays everything and then chases five friends for weeks. SplitPot flips it: everyone pays their own share, and the payee only gets paid when the whole group has paid." |
| 0:20–0:50 | Create a pot | `/create`: type a title ("Dinner"), paste the payee address, share `0.0002`, seats `2`, a deadline 20 minutes out. Point at the live summary line. Click Create, confirm in MetaMask, land on `/pot/<new id>`. | "The payee, the share, the seats and the deadline are fixed when the pot is created. Nobody can edit it later, not even me." |
| 0:50–1:35 | Last payer pays the payee atomically | Open `/pot/5`: Completed, 2 / 2, both payers listed. Then the explorer tab for `0x2cf69179…`: two tUSD8 transfers, 0.0002 from account 2 to SplitPot and 0.0004 from SplitPot to the payee. (Or, with the optional prepared pot: as account 2, click "Approve 0.0002 tUSD8", confirm, click "Pay 0.0002 tUSD8", confirm, and watch it turn Completed.) | "Each payer approves exactly one share, never unlimited. The payment that fills the last seat also sends the whole total to the payee, in the same transaction. There's no claim step and no moment where a middleman holds the money." |
| 1:35–2:05 | Expired pot, per-person refund | After 2026-12-10 18:00 UTC: `/pot/4` shows Expired. As account 1, click "Withdraw my share (0.0001 tUSD8)", confirm; the page says "Refunded" and the payer row gets the "refunded" tag. Before then: `/pot/2`, Expired, both payers tagged "refunded". | "If the group doesn't fill the pot in time, nothing happens automatically, but nobody is stuck either: after the deadline each payer can withdraw their own share. Nobody can refund for someone else, and one blocked payer can't block the rest." |
| 2:05–2:30 | Safety design | `/about`, scroll through the rules and trust section. Then show the test table in the README on GitHub. | "There's no owner, no admin key, no fee and no upgrade. Five invariants run on random sequences of creates, payments, refunds and time jumps, and check that the contract always holds what it owes and that every transfer moves exactly the right amount, plus fork tests against the real tUSD8." |
| 2:30–2:50 | Tech and honest limits | README, Limitations section. | "It's a Solidity contract on Aevum's Shanghai EVM with a Next.js and wagmi front end, built on the Aevum Starter Kit. Honest limits: testnet only and unaudited; tUSD8's issuer can pause or blacklist; and with no allowlist, someone could fill seats with throwaway addresses to block a pot, though everyone still gets refunded." |
| 2:50–3:00 | Close | Home page with the live URL visible. | "SplitPot: everyone pays their share, the payee gets paid the moment the pot is full, and if it isn't full in time, each payer can withdraw their own share. The link is in the description." |

---

## Judge Q&A

**Where is the money while a pot is open?**
In the SplitPot contract, counted per pot. `totalHeld` tracks everything the contract owes, and an
invariant test checks that its tUSD8 balance never drops below that. Nobody, us included, can move it
anywhere except to the payee (when the last seat is paid) or back to each payer (after the deadline).

**What exactly happens on the last payment?**
`pay` checks the pot is open and the caller hasn't paid, records the payment, marks the pot completed,
then pulls the caller's share and sends `share × seats` to the payee, all in one transaction. If the
transfer to the payee fails (for example, the payee is blacklisted on tUSD8), the whole transaction
reverts and the pot stays open, so it's never "completed" without the payee being paid.

**Do I have to trust you?**
Not with the money. The contract has no owner, admin, fee, pause or upgrade path, and the deployed
bytecode matches the source at commit `de327d9` (apart from the immutable token address). You do have
to trust tUSD8's issuer (see below) and the fact that the contract is unaudited.

**What are the tUSD8 risks?**
tUSD8 is an upgradeable, pausable FiatToken. Its issuer can pause all transfers (payments, payouts and
refunds revert until the unpause, and shares stay locked in the contract until then), blacklist an address (a blacklisted payee blocks
completion, so the pot expires and each payer can withdraw their share; a blacklisted payer can't refund until unblocked,
and nobody else is affected), or upgrade the token's code. SplitPot can't prevent any of that; it's
listed on the About page and in the README.

**Can someone grief a pot?**
Yes, with throwaway addresses: one person can fill all but one seat and keep the real group from
completing it. They pay a real share per seat. Everyone's share stays locked until the deadline;
then each payer can withdraw their own share (if tUSD8 isn't paused and they aren't blacklisted), but
the gas is gone and the pot is spoiled. Fixing it needs an allowlist, which we left out to keep pots
shareable by link.

**What happens at the exact deadline second?**
The pot is expired: `pay` requires `block.timestamp < deadline` and `refund` requires `>=`, so there's
no overlap and no gap. The app counts down from the latest block's time and disables Pay with less
than 60 seconds left.

**How did you test it?**
39 unit tests, 2 fuzz tests, 5 invariants (128 runs × 250 random calls) and 3 fork tests against the
real tUSD8, plus three flows on Aevum testnet: a completed pot, an expired and refunded pot, and a race
for the last seat where the losing payment reverted. The hashes are in the README.

**What did you take from the Aevum Starter Kit?**
The project started from the kit (MIT, PQA Labs, commit `e87bcff`), and we kept its git history. We
reused its Foundry setup, Shanghai opcode check, Makefile, CI workflow, chain config and log-chunking
helper, and the web app's wallet and network plumbing. We replaced its Checkout example with SplitPot's
contract, tests and pages. The kit's copyright is in `LICENSE`, the details are in `NOTICE.md`, and each
adapted file says where it came from.
