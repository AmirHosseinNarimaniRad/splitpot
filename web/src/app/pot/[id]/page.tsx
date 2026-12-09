"use client";

import { addressUrl, erc20Abi, POT_STATES, splitPotAbi, txUrl, type PotState } from "@aevum-kit/aevum";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { isAddressEqual, type Address, type Hash } from "viem";
import { useAccount, useReadContract, useReadContracts } from "wagmi";
import { useToken } from "@/components/useToken";
import { useChainNow } from "@/lib/chainTime";
import { explain } from "@/lib/errors";
import { formatAmount, formatDuration, formatUtc, short } from "@/lib/format";
import { useNetwork } from "@/lib/network";
import { busyLabel, useTx } from "@/lib/tx";

/** Pay is disabled this close to the deadline: the payment could land after it and revert. */
const PAY_CUTOFF = 60;
const POLL_MS = 4000;

export default function PotPage() {
  const params = useParams<{ id: string }>();
  const raw = String(params.id ?? "");
  const potId = /^[1-9]\d{0,30}$/.test(raw) ? BigInt(raw) : undefined;

  const { net, select } = useNetwork();
  const chainId = net.chain.id;
  const splitPot = net.splitPot;
  const { address: me, isConnected, chainId: walletChain } = useAccount();
  const onChain = isConnected && walletChain === chainId;
  const token = useToken();
  const { now } = useChainNow();
  const tx = useTx();
  const [copied, setCopied] = useState(false);

  const enabled = Boolean(splitPot && potId !== undefined);
  const pot = useReadContract({
    address: splitPot,
    abi: splitPotAbi,
    functionName: "getPot",
    args: potId !== undefined ? [potId] : undefined,
    chainId,
    query: { enabled, refetchInterval: POLL_MS, retry: 1 },
  });
  const payers = useReadContract({
    address: splitPot,
    abi: splitPotAbi,
    functionName: "getPayers",
    args: potId !== undefined ? [potId] : undefined,
    chainId,
    query: { enabled: enabled && pot.isSuccess, refetchInterval: POLL_MS },
  });
  const mine = useReadContracts({
    contracts:
      splitPot && me && potId !== undefined && token.address
        ? [
            { address: splitPot, abi: splitPotAbi, functionName: "hasPaid", args: [potId, me], chainId },
            { address: splitPot, abi: splitPotAbi, functionName: "hasRefunded", args: [potId, me], chainId },
            { address: token.address, abi: erc20Abi, functionName: "allowance", args: [me, splitPot], chainId },
            { address: token.address, abi: erc20Abi, functionName: "balanceOf", args: [me], chainId },
          ]
        : [],
    query: { enabled: Boolean(onChain && pot.isSuccess), refetchInterval: POLL_MS },
  });

  const refetch = () => Promise.all([pot.refetch(), payers.refetch(), mine.refetch()]);
  const money = (v: bigint) => formatAmount(v, token.decimals, token.symbol);

  // ---------- not ready / not found ----------
  if (potId === undefined) return <Message title="Not a pot number" body={`"${raw}" isn't a pot number. Pot numbers start at 1.`} />;
  if (!splitPot) return <Message title={`Pot #${raw}`} body={`SplitPot isn't configured for ${net.chain.name} yet.`} />;
  if (pot.isError) return <Message title={`Pot #${raw}`} body={explain(pot.error)} />;
  if (!pot.data) return <Message title={`Pot #${raw}`} body="Loading the pot…" />;

  const p = pot.data;
  const deadline = Number(p.deadline);
  const remaining = now !== undefined ? deadline - now : undefined;
  // The contract's state, but a pot whose deadline passed by chain time is Expired even before
  // the next poll (at the exact deadline second the contract also says Expired).
  const state: PotState = p.completed ? "Completed" : remaining !== undefined && remaining <= 0 ? "Expired" : (POT_STATES[p.state] ?? "Open");
  const left = p.seats - p.paidCount;

  const [hasPaid, hasRefunded, allowance, balance] = (mine.data ?? []).map((r) => r.result) as [
    boolean | undefined,
    boolean | undefined,
    bigint | undefined,
    bigint | undefined,
  ];
  const mineLoaded = hasPaid !== undefined && allowance !== undefined && balance !== undefined;
  const share = p.share;
  const approved = allowance !== undefined && allowance >= share;
  // An approval this pot can't use any more: already paid, or the pot is closed.
  const unusedApproval = allowance !== undefined && allowance > 0n && (hasPaid === true || state !== "Open");

  async function approve(amount: bigint) {
    if (!token.address || !splitPot) return;
    // Exactly one share (or 0 to reset). Never an unlimited approval.
    const r = await tx.send({ address: token.address, abi: erc20Abi, functionName: "approve", args: [splitPot, amount] });
    if (r) await refetch();
  }
  async function pay() {
    const r = await tx.send({ address: splitPot!, abi: splitPotAbi, functionName: "pay", args: [potId!] });
    await refetch();
    return r;
  }
  async function refund() {
    const r = await tx.send({ address: splitPot!, abi: splitPotAbi, functionName: "refund", args: [potId!] });
    await refetch();
    return r;
  }
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  // ---------- actions ----------
  let action: ReactNode;
  const busy = tx.busy;
  const label = busyLabel(tx.state.phase);
  if (!isConnected) {
    action = <div className="notice warn">Connect your wallet to pay or withdraw.</div>;
  } else if (!onChain) {
    action = (
      <div className="notice warn">
        <span>Your wallet is on another network. Switch to {net.chain.name}.</span>
        <div>
          <button type="button" className="btn warn small" onClick={() => select(net.key)}>
            Switch network
          </button>
        </div>
      </div>
    );
  } else if (!mineLoaded) {
    action = <p className="fine">Reading your wallet…</p>;
  } else if (state === "Completed") {
    action = (
      <div className="notice good">
        <strong>Paid to {short(p.payee)}</strong>
        <span>
          All {p.seats} seats were paid and {money(p.total)} went to the payee in the same transaction.
          {hasPaid ? " You were one of the payers." : ""}
        </span>
      </div>
    );
  } else if (state === "Expired") {
    if (hasPaid && hasRefunded) action = <div className="notice good">Refunded. Your {money(share)} is back in your wallet.</div>;
    else if (hasPaid)
      action = (
        <div className="stack" style={{ gap: 10 }}>
          <div className="notice warn">The deadline passed before every seat was paid. Withdraw your share whenever you like; it has no time limit.</div>
          <button type="button" className="btn big block" disabled={busy} onClick={refund}>
            {label ?? `Withdraw my share (${money(share)})`}
          </button>
        </div>
      );
    else action = <div className="notice warn">This pot expired before it filled. You didn&apos;t pay into it, so there is nothing to withdraw.</div>;
  } else if (hasPaid) {
    action = (
      <div className="notice good">
        You&apos;ve paid. Waiting for {left} more {left === 1 ? "payer" : "payers"}.
      </div>
    );
  } else {
    const tooLate = remaining !== undefined && remaining < PAY_CUTOFF;
    const tooPoor = balance! < share;
    action = (
      <div className="stack" style={{ gap: 10 }}>
        <ol className="steps">
          <li className={`step ${approved ? "done" : "active"}`}>
            <span className="step-dot">1</span>
            <div className="step-body">
              <div className="step-top">
                <span className="step-title">Approve 1 share</span>
                <span className="step-state">{approved ? "done" : "to do"}</span>
              </div>
              <p className="step-who">Lets SplitPot take exactly {money(share)} from your wallet, once.</p>
            </div>
          </li>
          <li className={`step ${approved ? "active" : ""}`}>
            <span className="step-dot">2</span>
            <div className="step-body">
              <div className="step-top">
                <span className="step-title">Pay</span>
                <span className="step-state">{approved ? "to do" : "after step 1"}</span>
              </div>
              <p className="step-who">{left === 1 ? `Yours is the last seat: this payment sends ${money(p.total)} to the payee.` : `${left} seats left.`}</p>
            </div>
          </li>
        </ol>
        {tooPoor && (
          <div className="notice warn">
            You have {money(balance!)}. One share is {money(share)}.
          </div>
        )}
        {tooLate && <div className="notice warn">Less than a minute is left. A payment now could land after the deadline, so paying is closed.</div>}
        {approved ? (
          <button type="button" className="btn big block" disabled={busy || tooPoor || tooLate} onClick={pay}>
            {label ?? `Pay ${money(share)}`}
          </button>
        ) : (
          <button type="button" className="btn big block" disabled={busy || tooPoor || tooLate} onClick={() => approve(share)}>
            {label ?? `Approve ${money(share)}`}
          </button>
        )}
      </div>
    );
  }

  const pct = Math.round((p.paidCount / p.seats) * 100);
  const list = payers.data ? payers.data[0].map((a, i) => ({ address: a as Address, refunded: payers.data![1][i] })) : [];

  return (
    <main className="shell">
      <section className="page-head">
        <div>
          <p className="eyebrow">Pot #{potId.toString()}</p>
          <h1>{p.title || `Pot #${potId.toString()}`}</h1>
          <div className="row" style={{ marginTop: 14, gap: 10, alignItems: "center" }}>
            <span className={`status-pill ${state === "Completed" ? "good" : state === "Expired" ? "warn" : "open"}`}>{state}</span>
            <span className="fine">
              {p.paidCount} / {p.seats} paid
            </span>
          </div>
        </div>
      </section>

      <section className="grid-2">
        <div className="stack">
          <div className="card">
            <div className="progress" aria-label={`${p.paidCount} of ${p.seats} seats paid`}>
              <span style={{ width: `${pct}%` }} />
            </div>
            <dl className="kv" style={{ marginTop: 18 }}>
              <dt>Share</dt>
              <dd>{money(share)}</dd>
              <dt>Seats</dt>
              <dd>
                {p.paidCount} paid of {p.seats}
              </dd>
              <dt>Total</dt>
              <dd>{money(p.total)}</dd>
              <dt>Payee</dt>
              <dd>
                {net.hasExplorer ? (
                  <a href={addressUrl(p.payee)} target="_blank" rel="noreferrer">
                    {p.payee}
                  </a>
                ) : (
                  p.payee
                )}
              </dd>
              <dt>Deadline</dt>
              <dd>
                {formatUtc(deadline)}
                <br />
                <span className="fine">
                  {state === "Completed"
                    ? "no longer matters: the pot is complete"
                    : remaining === undefined
                      ? "reading the chain time…"
                      : remaining > 0
                        ? `${formatDuration(remaining)} left (chain time)`
                        : "passed"}
                </span>
              </dd>
            </dl>
          </div>

          <div className="card">
            <h2>Payers</h2>
            <p className="sub">In payment order. Read from the contract.</p>
            {list.length === 0 ? (
              <p className="fine">Nobody has paid yet.</p>
            ) : (
              <ol className="lines" style={{ margin: 0, paddingLeft: 20 }}>
                {list.map((x) => (
                  <li key={x.address} className="mono" style={{ fontSize: 14 }}>
                    {x.address}
                    {me && isAddressEqual(me, x.address) && <span className="tag" style={{ marginLeft: 8 }}>you</span>}
                    {x.refunded && <span className="tag" style={{ marginLeft: 8 }}>refunded</span>}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>

        <div className="stack">
          <div className="card stack" style={{ gap: 12 }}>
            <h2>Your part</h2>
            {action}
            <TxNotice state={tx.state} hasExplorer={net.hasExplorer} />
            {onChain && unusedApproval && (
              <div className="notice warn">
                <span>
                  You still have an approval of {money(allowance!)} for SplitPot that this pot can&apos;t use. You can set it back to 0.
                </span>
                <div>
                  <button type="button" className="btn warn small" disabled={busy} onClick={() => approve(0n)}>
                    Reset approval to 0
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="card info">
            <h2>Share this pot</h2>
            <p className="sub">
              Send the link only to the people who should pay. Anyone with the link can take a seat, and the pot completes only when every seat
              is paid.
            </p>
            <button type="button" className="btn secondary block" onClick={copyLink}>
              {copied ? "Link copied" : "Copy link"}
            </button>
            <p className="check-detail" style={{ marginTop: 12 }}>
              Before you pay, check the payee address with the person who should receive the money. Anyone can create a pot with any payee and
              title.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}

function TxNotice({ state, hasExplorer }: { state: ReturnType<typeof useTx>["state"]; hasExplorer: boolean }) {
  if (state.phase === "idle" || state.phase === "simulating" || state.phase === "signing") return null;
  const link = state.hash ? <HashLink hash={state.hash} hasExplorer={hasExplorer} /> : null;
  if (state.phase === "failed")
    return (
      <div className="notice bad" role="alert">
        <span>{state.error}</span>
        {link}
      </div>
    );
  if (state.phase === "pending")
    return (
      <div className="notice warn" role="status">
        <span>Sent. Waiting for it to be included in a block.</span>
        {link}
      </div>
    );
  return (
    <div className="notice good" role="status">
      <span>Done.</span>
      {link}
    </div>
  );
}

function HashLink({ hash, hasExplorer }: { hash: Hash; hasExplorer: boolean }) {
  return hasExplorer ? (
    <a className="mono fine" href={txUrl(hash)} target="_blank" rel="noreferrer">
      {short(hash, 10, 8)}
    </a>
  ) : (
    <span className="mono fine">{short(hash, 10, 8)}</span>
  );
}

function Message({ title, body }: { title: string; body: string }) {
  return (
    <main className="shell">
      <section className="page-head">
        <div>
          <h1>{title}</h1>
          <p className="lede">{body}</p>
          <p style={{ marginTop: 18 }}>
            <Link href="/">Back to Home</Link>
          </p>
        </div>
      </section>
    </main>
  );
}
