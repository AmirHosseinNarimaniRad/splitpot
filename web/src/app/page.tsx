"use client";
// Adapted from Aevum Starter Kit (MIT, PQA Labs), web/src/app/page.tsx at e87bcff.

import { erc20Abi } from "@aevum-kit/aevum";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { formatEther, formatUnits } from "viem";
import { useAccount, useBalance, useBytecode, useReadContract, useWatchAsset } from "wagmi";
import { CheckIcon, CrossIcon, WarnIcon } from "@/components/Icons";
import { useToken } from "@/components/useToken";
import { FAUCET_URL } from "@/lib/env";
import { useNetwork } from "@/lib/network";
import { short } from "@/lib/format";

type Status = "ok" | "warn" | "bad" | "idle";
interface Check {
  title: string;
  status: Status;
  value: string;
  detail: string;
  action?: { label: string; href?: string; onClick?: () => void };
}

const FAUCET_COPY = "Get free test tokens from the QDay faucet.";

// Shown on a fork, where balances surprise people: they are the real testnet balances.
const FORK_COPY = "Copied from Aevum testnet when the fork started. Spending it here doesn't touch the real testnet.";

export default function HomePage() {
  const { net, select } = useNetwork();
  const appChain = net.chain;
  const chainMode = net.key;
  const splitPotAddress = net.splitPot;
  const { address, isConnected, chainId, connector } = useAccount();
  const onChain = isConnected && chainId === appChain.id;
  const token = useToken();
  const router = useRouter();
  const [potId, setPotId] = useState("");

  const gas = useBalance({ address, chainId: appChain.id, query: { enabled: onChain } });
  const tokenBal = useReadContract({
    address: token.address,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: appChain.id,
    query: { enabled: onChain && Boolean(token.address) },
  });
  const code = useBytecode({ address: splitPotAddress, chainId: appChain.id, query: { enabled: Boolean(splitPotAddress) } });

  // Wallets don't list tokens on custom networks by themselves. This asks the wallet to show it
  // on the network it is on now (the app's network, since the button only shows when onChain).
  const { watchAsset } = useWatchAsset();
  const addToken =
    onChain && token.address
      ? {
          label: `Add ${token.symbol} to wallet`,
          onClick: () =>
            watchAsset({ type: "ERC20", options: { address: token.address!, symbol: token.symbol, decimals: token.decimals } }),
        }
      : undefined;
  const faucet = { label: "Open the faucet", href: FAUCET_URL };

  const gasValue = gas.data?.value;
  const tokenValue = tokenBal.data;
  const gasSymbol = appChain.nativeCurrency.symbol;

  const checks: Check[] = [
    isConnected
      ? { title: "Wallet", status: "ok", value: short(address ?? ""), detail: `${connector?.name ?? "Wallet"} is connected.` }
      : { title: "Wallet", status: "bad", value: "not connected", detail: "Connect MetaMask, Rabby or any browser wallet with the button at the top right." },
    !isConnected
      ? { title: "Network", status: "idle", value: "—", detail: `Needs ${appChain.name} (${appChain.id}).` }
      : onChain
        ? { title: "Network", status: "ok", value: `chain ${appChain.id}`, detail: `On ${appChain.name}.` }
        : {
            title: "Network",
            status: "bad",
            value: `chain ${chainId}`,
            detail: `Switch to ${appChain.name} (${appChain.id}). Your wallet will offer to add it.`,
            action: { label: "Switch network", onClick: () => select(net.key) },
          },
    !onChain || gasValue === undefined
      ? { title: `Gas (${gasSymbol})`, status: "idle", value: "—", detail: "Pays for every transaction: create, approve, pay and refund." }
      : gasValue > 0n
        ? { title: `Gas (${gasSymbol})`, status: "ok", value: `${Number(formatEther(gasValue)).toFixed(4)} ${gasSymbol}`, detail: chainMode === "fork" ? FORK_COPY : "Enough for many transactions." }
        : chainMode === "aevum"
          ? { title: "Gas (tQDAY)", status: "warn", value: "0 tQDAY", detail: FAUCET_COPY, action: faucet }
          : { title: "Gas", status: "warn", value: "0", detail: chainMode === "fork" ? "Give yourself tQDAY and tUSD8 with `make deal TO=<address>`." : "Import one of anvil's default accounts into your wallet (local chain only)." },
    !onChain || tokenValue === undefined
      ? { title: `${token.symbol} balance`, status: "idle", value: "—", detail: "The test stablecoin every pot uses (6 decimals)." }
      : tokenValue > 0n
        ? { title: `${token.symbol} balance`, status: "ok", value: `${formatUnits(tokenValue, token.decimals)} ${token.symbol}`, detail: chainMode === "fork" ? "Ready to pay. Also copied from Aevum testnet." : "Ready to pay.", action: addToken }
        : chainMode === "aevum"
          ? { title: "tUSD8 balance", status: "warn", value: "0 tUSD8", detail: FAUCET_COPY, action: faucet }
          : { title: `${token.symbol} balance`, status: "warn", value: "0", detail: chainMode === "fork" ? "On a fork, give yourself tUSD8 with `make deal TO=<address>`." : "MockUSD8 lets anyone mint: `make mint TO=<address>`.", action: addToken },
    !splitPotAddress
      ? { title: "SplitPot contract", status: "warn", value: "not set", detail: `SplitPot isn't configured for ${appChain.name} yet.` }
      : code.isLoading
        ? { title: "SplitPot contract", status: "idle", value: short(splitPotAddress), detail: "Looking it up…" }
        : code.data && code.data !== "0x"
          ? { title: "SplitPot contract", status: "ok", value: short(splitPotAddress), detail: "Deployed and reachable." }
          : { title: "SplitPot contract", status: "bad", value: short(splitPotAddress), detail: `No contract at this address on ${appChain.name}.` },
  ];

  const ready = checks.every((c) => c.status === "ok");
  const idValid = /^[1-9]\d{0,17}$/.test(potId.trim());
  const openPot = (e: FormEvent) => {
    e.preventDefault();
    if (idValid) router.push(`/pot/${potId.trim()}`);
  };

  return (
    <main className="shell">
      <section className="page-head">
        <div>
          <p className="eyebrow">Group checkout · QDay Aevum testnet</p>
          <h1>Split one payment between a group.</h1>
          <p className="lede">
            Create a pot: who gets paid, the share each person pays in {token.symbol}, how many seats and a deadline. Everyone pays their
            share from their own wallet. The payment that fills the last seat sends the full total to the payee in the same transaction. If
            the pot isn&apos;t full by the deadline, each payer can withdraw their own share. No admin, no fees, no edits.
          </p>
          <div className="row" style={{ marginTop: 24, gap: 12 }}>
            <Link className="btn big" href="/create">
              Create a pot
            </Link>
            <Link className="btn big secondary" href="/pots">
              My pots
            </Link>
            <form onSubmit={openPot} className="row" style={{ gap: 8, alignItems: "center" }} aria-label="Open a pot">
              <label htmlFor="pot-id" className="fine">
                or open pot #
              </label>
              <input
                id="pot-id"
                className="field"
                style={{ width: 110 }}
                inputMode="numeric"
                placeholder="1"
                value={potId}
                onChange={(e) => setPotId(e.target.value)}
              />
              <button type="submit" className="btn secondary" disabled={!idValid}>
                Open
              </button>
            </form>
          </div>
        </div>
      </section>

      <section className="grid-2">
        <div className="card flush" aria-label="Your setup">
          <div className="check" style={{ borderTop: 0 }}>
            <div className="check-body">
              <div className="check-top">
                <span className="check-title">Your setup</span>
                <span className={`check-value ${ready ? "" : "warn"}`}>{ready ? "ready" : "not ready yet"}</span>
              </div>
            </div>
          </div>
          {checks.map((c) => (
            <div className="check" key={c.title}>
              <div className={`chip ${c.status}`}>
                {c.status === "ok" ? <CheckIcon /> : c.status === "bad" ? <CrossIcon /> : c.status === "warn" ? <WarnIcon /> : null}
              </div>
              <div className="check-body">
                <div className="check-top">
                  <span className="check-title">{c.title}</span>
                  <span className={`check-value ${c.status === "warn" ? "warn" : c.status === "bad" ? "bad" : ""}`}>{c.value}</span>
                </div>
                <p className="check-detail">{c.detail}</p>
                {c.action && (
                  <div className="check-action">
                    {c.action.href ? (
                      <a className="btn small" href={c.action.href} target="_blank" rel="noreferrer">
                        {c.action.label}
                      </a>
                    ) : (
                      <button type="button" className="btn small" onClick={c.action.onClick}>
                        {c.action.label}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="card">
          <h2>How it works</h2>
          <ol className="steps" style={{ marginTop: 8 }}>
            {[
              ["Create", "Set the payee, the share, the number of seats (2 to 100) and a deadline. Nothing is charged."],
              ["Share the link", "Send the pot's page to the group. Everyone checks the payee address."],
              ["Pay", `Each person approves exactly one share of ${token.symbol}, then pays. One share per address.`],
              ["Done", "The last seat sends the total to the payee at once. If time runs out first, each payer withdraws their share."],
            ].map(([title, body], i) => (
              <li className="step" key={title}>
                <span className="step-dot">{i + 1}</span>
                <div className="step-body">
                  <span className="step-title" style={{ color: "var(--text)" }}>
                    {title}
                  </span>
                  <p className="step-who">{body}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="fine" style={{ marginTop: 8 }}>
            Every transaction needs a little {gasSymbol} for gas. Test tokens are free; they have no real value.
          </p>
        </div>
      </section>
    </main>
  );
}
