"use client";

import { fiatTokenAbi, splitPotAbi } from "@aevum-kit/aevum";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { getAddress, isAddress, isAddressEqual, parseEventLogs, parseUnits, zeroAddress, type Address } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { useToken } from "@/components/useToken";
import { byteLength, formatAmount, formatDuration, formatUtc, short } from "@/lib/format";
import { useNetwork } from "@/lib/network";
import { busyLabel, useTx } from "@/lib/tx";

// Limits from contracts/src/SplitPot.sol.
const MIN_SEATS = 2;
const MAX_SEATS = 100;
const MIN_DURATION = 10 * 60;
const MAX_DURATION = 30 * 24 * 60 * 60;
const MAX_TITLE_BYTES = 64;
const MAX_UINT128 = (1n << 128n) - 1n;
// The transaction lands a little after the click. Keep this much room inside the limits.
const MARGIN = 60;

/** "2026-12-09" + "18:00" read as UTC → unix seconds. */
function parseUtc(date: string, time: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return undefined;
  const ms = Date.parse(`${date}T${time}:00Z`);
  return Number.isNaN(ms) ? undefined : Math.floor(ms / 1000);
}

/** Tomorrow at this hour (UTC), as the form's starting deadline. */
function defaultDeadline(): { date: string; time: string } {
  const d = new Date(Date.now() + 24 * 3600 * 1000);
  d.setUTCMinutes(0, 0, 0);
  const iso = d.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

/**
 * False while rendering on the server and during hydration, true afterwards. This page is prerendered at
 * build time, so anything computed from the clock must wait for it, or React reports a hydration mismatch.
 */
const noSubscribe = () => () => {};
function useMounted(): boolean {
  return useSyncExternalStore(noSubscribe, () => true, () => false);
}

function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export default function CreatePage() {
  const { net, select } = useNetwork();
  const { isConnected, chainId } = useAccount();
  const onChain = isConnected && chainId === net.chain.id;
  const splitPot = net.splitPot;
  const token = useToken();
  const router = useRouter();
  const now = useNow();
  const mounted = useMounted();
  const tx = useTx();

  const [payee, setPayee] = useState("");
  const [share, setShare] = useState("");
  const [seats, setSeats] = useState("3");
  const [deadline, setDeadline] = useState(defaultDeadline);
  const [title, setTitle] = useState("");
  const [touched, setTouched] = useState(false);

  // ---- payee ----
  const payeeTrim = payee.trim();
  const payeeAddress: Address | undefined = isAddress(payeeTrim) ? getAddress(payeeTrim) : undefined;
  const blacklisted = useReadContract({
    address: token.address,
    abi: fiatTokenAbi,
    functionName: "isBlacklisted",
    args: payeeAddress ? [payeeAddress] : undefined,
    chainId: net.chain.id,
    // MockUSD8 on a local anvil chain has no blacklist.
    query: { enabled: Boolean(payeeAddress && token.address && net.key !== "local") },
  });
  let payeeError: string | undefined;
  if (!payeeTrim) payeeError = "Enter the address that receives the total.";
  else if (!payeeAddress)
    payeeError = /^0x[0-9a-fA-F]{40}$/.test(payeeTrim)
      ? "The checksum doesn't match. Copy the address again, or paste it all in lowercase."
      : "This isn't an address. It starts with 0x and has 40 hex characters.";
  else if (isAddressEqual(payeeAddress, zeroAddress)) payeeError = "The zero address can't receive anything.";
  else if (splitPot && isAddressEqual(payeeAddress, splitPot)) payeeError = "The payee can't be the SplitPot contract itself.";
  else if (token.address && isAddressEqual(payeeAddress, token.address)) payeeError = `The payee can't be the ${token.symbol} contract.`;
  else if (blacklisted.data === true)
    payeeError = `The ${token.symbol} issuer has blacklisted this address. It can't receive ${token.symbol}, so the pot could never pay out.`;

  // ---- share ----
  const shareTrim = share.trim();
  const shareUnits = useMemo(() => {
    if (!new RegExp(`^\\d+(\\.\\d{1,${token.decimals}})?$`).test(shareTrim)) return undefined;
    try {
      return parseUnits(shareTrim, token.decimals);
    } catch {
      return undefined;
    }
  }, [shareTrim, token.decimals]);
  let shareError: string | undefined;
  if (!shareTrim) shareError = "Enter what each person pays.";
  else if (shareUnits === undefined) shareError = `Enter a number with at most ${token.decimals} decimals, like 12.50.`;
  else if (shareUnits === 0n) shareError = "The share must be more than zero.";
  else if (shareUnits > MAX_UINT128) shareError = "That share is too large.";

  // ---- seats ----
  const seatsNum = /^\d+$/.test(seats.trim()) ? Number(seats.trim()) : NaN;
  const seatsError =
    Number.isInteger(seatsNum) && seatsNum >= MIN_SEATS && seatsNum <= MAX_SEATS ? undefined : `Enter a whole number from ${MIN_SEATS} to ${MAX_SEATS}.`;

  // ---- deadline ----
  const deadlineTs = parseUtc(deadline.date, deadline.time);
  let deadlineError: string | undefined;
  if (deadlineTs === undefined) deadlineError = "Pick a date and a time (UTC).";
  else if (deadlineTs < now + MIN_DURATION + MARGIN) deadlineError = "The deadline must be at least 11 minutes from now (10 minutes, plus a minute for the transaction).";
  else if (deadlineTs > now + MAX_DURATION) deadlineError = "The deadline can be at most 30 days from now.";

  // ---- title ----
  const titleBytes = byteLength(title);
  const titleError = titleBytes > MAX_TITLE_BYTES ? `The title is ${titleBytes} bytes; the limit is ${MAX_TITLE_BYTES}.` : undefined;

  // The blacklist check only runs where the token has one. If the read itself fails, don't block.
  const blacklistKnown = net.key === "local" || blacklisted.data !== undefined || blacklisted.isError;
  const formValid = !payeeError && !shareError && !seatsError && !deadlineError && !titleError && blacklistKnown;

  const total = shareUnits !== undefined && !seatsError ? shareUnits * BigInt(seatsNum) : undefined;
  const money = (v: bigint) => formatAmount(v, token.decimals, token.symbol);

  const blocker = !isConnected
    ? "Connect your wallet to create a pot."
    : !onChain
      ? `Switch your wallet to ${net.chain.name}.`
      : !splitPot
        ? `SplitPot isn't configured for ${net.chain.name} yet.`
        : undefined;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (!formValid || blocker || !splitPot || !payeeAddress || shareUnits === undefined || deadlineTs === undefined) return;
    const receipt = await tx.send({
      address: splitPot,
      abi: splitPotAbi,
      functionName: "createPot",
      args: [payeeAddress, shareUnits, seatsNum, BigInt(deadlineTs), title],
    });
    if (!receipt) return;
    const [created] = parseEventLogs({ abi: splitPotAbi, eventName: "PotCreated", logs: receipt.logs });
    if (created) router.push(`/pot/${created.args.potId.toString()}`);
  }

  const show = (err: string | undefined, filled: boolean) => (err && (touched || filled) ? err : undefined);

  return (
    <main className="shell">
      <section className="page-head">
        <div>
          <p className="eyebrow">New pot</p>
          <h1>Create a pot</h1>
          <p className="lede">Everything here is fixed once the pot is created. Nobody, including you, can change it later.</p>
        </div>
      </section>

      <form className="grid-2" onSubmit={submit} noValidate>
        <div className="card stack" style={{ gap: 18 }}>
          <Field id="payee" label="Payee" hint="The address that receives the total when the last seat is paid." error={show(payeeError, Boolean(payeeTrim))}>
            <input
              id="payee"
              className="field"
              placeholder="0x…"
              autoComplete="off"
              spellCheck={false}
              value={payee}
              onChange={(e) => setPayee(e.target.value)}
            />
          </Field>

          <Field id="share" label={`Share per person (${token.symbol})`} hint={`What each address pays, up to ${token.decimals} decimals.`} error={show(shareError, Boolean(shareTrim))}>
            <input id="share" className="field" inputMode="decimal" placeholder="10.00" autoComplete="off" value={share} onChange={(e) => setShare(e.target.value)} />
          </Field>

          <Field id="seats" label="Seats" hint={`How many people pay, ${MIN_SEATS} to ${MAX_SEATS}. The pot completes when all seats are paid.`} error={show(seatsError, true)}>
            <input id="seats" className="field" inputMode="numeric" value={seats} onChange={(e) => setSeats(e.target.value)} />
          </Field>

          <Field
            id="deadline-date"
            label="Deadline (UTC)"
            hint="10 minutes to 30 days from now. At this moment, an unfilled pot opens for refunds."
            error={show(deadlineError, true)}
          >
            <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
              <input
                id="deadline-date"
                type="date"
                className="field"
                value={deadline.date}
                onChange={(e) => setDeadline((d) => ({ ...d, date: e.target.value }))}
              />
              <input
                id="deadline-time"
                type="time"
                aria-label="Deadline time (UTC)"
                className="field"
                style={{ maxWidth: 140 }}
                value={deadline.time}
                onChange={(e) => setDeadline((d) => ({ ...d, time: e.target.value }))}
              />
            </div>
          </Field>

          <Field id="title" label="Title (optional)" hint={`${titleBytes} / ${MAX_TITLE_BYTES} bytes. Stored on-chain and visible to everyone.`} error={titleError}>
            <input id="title" className="field" placeholder="Team dinner" autoComplete="off" value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
        </div>

        <div className="stack">
          <div className="card">
            <h2>Summary</h2>
            <div className="lines" style={{ marginTop: 14 }}>
              <div className="line muted">
                <span>Share</span>
                <span className="num">{shareUnits !== undefined && !shareError ? money(shareUnits) : "—"}</span>
              </div>
              <div className="line muted">
                <span>Seats</span>
                <span className="num">{seatsError ? "—" : seatsNum}</span>
              </div>
              <div className="line muted">
                <span>Deadline</span>
                <span className="num">{mounted && deadlineTs !== undefined ? formatUtc(deadlineTs) : "—"}</span>
              </div>
              {mounted && deadlineTs !== undefined && deadlineTs > now && (
                <div className="line muted">
                  <span />
                  <span className="fine">in {formatDuration(deadlineTs - now)}</span>
                </div>
              )}
              <div className="rule" />
              <div className="line" style={{ alignItems: "baseline" }}>
                <span>Total to the payee</span>
                <span className="total">
                  {total !== undefined && !shareError ? formatAmount(total, token.decimals, "") : "—"}
                  <small> {token.symbol}</small>
                </span>
              </div>
            </div>
            {formValid && total !== undefined && payeeAddress && deadlineTs !== undefined && (
              <p className="check-detail" style={{ marginTop: 14 }} aria-live="polite">
                {seatsNum} people pay {money(shareUnits!)} each. {money(total)} goes to <span className="mono">{short(payeeAddress)}</span> when the last
                seat is paid. If it isn&apos;t full by {formatUtc(deadlineTs)}, each payer can withdraw their own share.
              </p>
            )}
          </div>

          <div className="card stack" style={{ gap: 12 }}>
            {blocker && (
              <div className="notice warn">
                <span>{blocker}</span>
                {isConnected && !onChain && (
                  <div>
                    <button type="button" className="btn warn small" onClick={() => select(net.key)}>
                      Switch network
                    </button>
                  </div>
                )}
              </div>
            )}
            {tx.state.phase === "failed" && tx.state.error && (
              <div className="notice bad" role="alert">
                <span>{tx.state.error}</span>
              </div>
            )}
            {tx.state.phase === "done" && (
              <div className="notice good" role="status">
                <span>Pot created. Opening it…</span>
              </div>
            )}
            <button type="submit" className="btn big block" disabled={Boolean(blocker) || tx.busy || (touched && !formValid)}>
              {busyLabel(tx.state.phase) ?? "Create pot"}
            </button>
            <p className="fine">Creating a pot moves no tokens. It costs only gas. You don&apos;t have to pay into your own pot.</p>
          </div>
        </div>
      </form>
    </main>
  );
}

function Field({ id, label, hint, error, children }: { id: string; label: string; hint: string; error?: string; children: ReactNode }) {
  return (
    <div className="stack" style={{ gap: 6 }}>
      <label htmlFor={id} className="check-title">
        {label}
      </label>
      {children}
      {error ? (
        <p className="check-detail" style={{ color: "var(--bad)" }} role="alert">
          {error}
        </p>
      ) : (
        <p className="fine">{hint}</p>
      )}
    </div>
  );
}
