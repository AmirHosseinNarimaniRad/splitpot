# SplitPot: 3-minute demo script

Live app: LIVE_URL_TBD. Network: Aevum testnet (chain 44005). Wallet: MetaMask with two accounts,
both holding a little tQDAY and tUSD8.

**Before recording**

- Create the "Dinner" pot ahead of time if you don't want to wait on camera: 2 seats, share 0.1 tUSD8,
  deadline at least 20 minutes out, payee = a third address you can show the balance of. Pay it once
  from account 1, so only the last seat is left. Pot id: DEMO_POT_TBD.
- Have these tabs open: `/create`, `/pot/DEMO_POT_TBD`, `/pot/2` (expired and refunded), `/pot/EXPIRED_POT_TBD`
  (expired, one payer, not yet refunded, if you made one), `/about`, and the payee's address on
  https://explorer-test.qday.info.
- MetaMask on account 2, Aevum testnet selected. Browser zoom 125% so the text is readable.

| Time | Beat | On screen | Say (roughly) |
|---|---|---|---|
| 0:00–0:20 | Problem | Home page `/`. | "Splitting a bill means one person pays everything and then chases five friends for weeks. SplitPot flips it: everyone pays their own share, and the payee only gets paid when the whole group has paid." |
| 0:20–0:50 | Create a pot | `/create`: type a title ("Dinner"), paste the payee address, share `0.1`, seats `2`, a deadline 20 minutes out. Point at the live summary line. Click Create, confirm in MetaMask, land on `/pot/<id>`. | "The payee, the share, the seats and the deadline are fixed when the pot is created. Nobody can edit it later, not even me." |
| 0:50–1:35 | Last payer pays the payee atomically | Switch to `/pot/DEMO_POT_TBD` (1 of 2 paid). With account 2: click "Approve 1 share", confirm; click "Pay", confirm. The badge turns Completed, 2 / 2. Open the pay transaction on the explorer and show the two tUSD8 transfers: payer → SplitPot, then SplitPot → payee, 0.2 tUSD8. | "I approve exactly one share, never unlimited. My payment fills the last seat, so in this same transaction the contract sends the full 0.2 to the payee. There's no claim step and no moment where the money sits with a middleman." |
| 1:35–2:05 | Expired pot, per-person refund | `/pot/2`: Expired, 2 of 3 paid, both payers tagged "refunded". If you have `/pot/EXPIRED_POT_TBD`, click "Withdraw my share" with the payer's account and show the balance go back up. | "If the group doesn't fill the pot in time, nobody is stuck. After the deadline each payer takes back their own share, one by one. Nobody can refund for someone else, and one blocked payer can't block the rest." |
| 2:05–2:30 | Safety design | `/about`, scroll through the rules and trust section. Then show the test table in the README on GitHub. | "There's no owner, no admin key, no fee and no upgrade. Five invariants run on random sequences of creates, payments, refunds and time jumps, and check that the contract always holds what it owes and that every transfer moves exactly the right amount, plus fork tests against the real tUSD8." |
| 2:30–2:50 | Tech and honest limits | README, Limitations section. | "It's a Solidity contract on Aevum's Shanghai EVM with a Next.js and wagmi front end, built on the Aevum Starter Kit. Honest limits: testnet only and unaudited; tUSD8's issuer can pause or blacklist; and with no allowlist, someone could fill seats with throwaway addresses to block a pot, though everyone still gets refunded." |
| 2:50–3:00 | Close | Home page with the live URL visible. | "SplitPot: everyone pays their share, the payee gets paid the moment the pot is full, and everyone gets their money back if it isn't. The link is in the description." |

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
refunds revert until the unpause; nothing is lost), blacklist an address (a blacklisted payee blocks
completion, so the pot expires and everyone refunds; a blacklisted payer can't refund until unblocked,
and nobody else is affected), or upgrade the token's code. SplitPot can't prevent any of that; it's
listed on the About page and in the README.

**Can someone grief a pot?**
Yes, with throwaway addresses: one person can fill all but one seat and keep the real group from
completing it. They pay a real share per seat and everyone can refund after the deadline, so nobody
loses money, but the pot is spoiled. Fixing it needs an allowlist, which we left out to keep pots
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
