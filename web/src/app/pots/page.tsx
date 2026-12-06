"use client";

import { getLogsChunked, POT_STATES, splitPotAbi } from "@aevum-kit/aevum";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { getAbiItem, type PublicClient } from "viem";
import { useAccount, usePublicClient, useReadContracts } from "wagmi";
import { useToken } from "@/components/useToken";
import { explain } from "@/lib/errors";
import { formatAmount, formatUtc } from "@/lib/format";
import { useNetwork } from "@/lib/network";

/** Without a deploy block, only this many recent blocks are scanned. */
const FALLBACK_RANGE = 20_000n;

const potCreated = getAbiItem({ abi: splitPotAbi, name: "PotCreated" });
const paid = getAbiItem({ abi: splitPotAbi, name: "Paid" });

interface Found {
  id: bigint;
  created: boolean;
  paid: boolean;
}

export default function MyPotsPage() {
  const { net, select } = useNetwork();
  const { address: me, isConnected, chainId } = useAccount();
  const onChain = isConnected && chainId === net.chain.id;
  const client = usePublicClient({ chainId: net.chain.id });
  const splitPot = net.splitPot;
  const token = useToken();
  const [progress, setProgress] = useState<{ done: bigint; total: bigint } | null>(null);

  const scan = useQuery({
    queryKey: ["my-pots", net.chain.id, splitPot, me, net.deployBlock?.toString()],
    enabled: Boolean(onChain && client && splitPot && me),
    staleTime: 30_000,
    queryFn: async () => {
      const c = client as PublicClient;
      const latest = await c.getBlockNumber();
      const fromBlock = net.deployBlock ?? (latest > FALLBACK_RANGE ? latest - FALLBACK_RANGE : 0n);
      // Two passes, each in chunks of at most 1,000 blocks (Aevum's eth_getLogs limit).
      const total = (latest - fromBlock + 1n) * 2n;
      const half = latest - fromBlock + 1n;
      setProgress({ done: 0n, total });
      const created = await getLogsChunked(c, {
        address: splitPot!,
        event: potCreated,
        args: { creator: me },
        fromBlock,
        toBlock: latest,
        onProgress: (done) => setProgress({ done, total }),
      });
      const payments = await getLogsChunked(c, {
        address: splitPot!,
        event: paid,
        args: { payer: me },
        fromBlock,
        toBlock: latest,
        onProgress: (done) => setProgress({ done: half + done, total }),
      });
      const byId = new Map<bigint, Found>();
      for (const l of created) {
        const id = (l.args as { potId: bigint }).potId;
        byId.set(id, { id, created: true, paid: byId.get(id)?.paid ?? false });
      }
      for (const l of payments) {
        const id = (l.args as { potId: bigint }).potId;
        byId.set(id, { id, created: byId.get(id)?.created ?? false, paid: true });
      }
      return { pots: [...byId.values()].sort((a, b) => (a.id < b.id ? 1 : -1)), fromBlock, latest, partial: net.deployBlock === undefined };
    },
  });

  const pots = scan.data?.pots ?? [];
  const details = useReadContracts({
    contracts: splitPot ? pots.map((p) => ({ address: splitPot, abi: splitPotAbi, functionName: "getPot", args: [p.id], chainId: net.chain.id }) as const) : [],
    query: { enabled: pots.length > 0 },
  });

  let body: ReactNode;
  if (!splitPot) body = <div className="empty">SplitPot isn&apos;t configured for {net.chain.name} yet.</div>;
  else if (!isConnected) body = <div className="empty">Connect your wallet to see the pots you created or paid into.</div>;
  else if (!onChain)
    body = (
      <div className="empty">
        <p>Your wallet is on another network.</p>
        <button type="button" className="btn warn small" style={{ marginTop: 12 }} onClick={() => select(net.key)}>
          Switch to {net.chain.name}
        </button>
      </div>
    );
  else if (scan.isError) body = <div className="empty">{explain(scan.error)}</div>;
  else if (scan.isPending)
    body = (
      <div className="empty">
        Reading events{progress && progress.total > 0n ? ` (${Number((progress.done * 100n) / progress.total)}%)` : ""}…
      </div>
    );
  else if (pots.length === 0) body = <div className="empty">No pots yet. <Link href="/create">Create one</Link>.</div>;
  else
    body = (
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Pot</th>
              <th>Title</th>
              <th>State</th>
              <th className="right">Paid</th>
              <th className="right">Share</th>
              <th>Deadline</th>
              <th>You</th>
            </tr>
          </thead>
          <tbody>
            {pots.map((p, i) => {
              const d = details.data?.[i]?.result as
                | { title: string; state: number; paidCount: number; seats: number; share: bigint; deadline: bigint }
                | undefined;
              return (
                <tr key={p.id.toString()}>
                  <td>
                    <Link href={`/pot/${p.id}`}>#{p.id.toString()}</Link>
                  </td>
                  <td style={{ whiteSpace: "normal" }}>{d ? d.title || "—" : "…"}</td>
                  <td>{d ? POT_STATES[d.state] : "…"}</td>
                  <td className="right num">{d ? `${d.paidCount} / ${d.seats}` : "…"}</td>
                  <td className="right num">{d ? formatAmount(d.share, token.decimals, token.symbol) : "…"}</td>
                  <td className="num">{d ? formatUtc(d.deadline) : "…"}</td>
                  <td>{[p.created && "created", p.paid && "paid"].filter(Boolean).join(", ")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );

  return (
    <main className="shell">
      <section className="page-head">
        <div>
          <p className="eyebrow">My pots</p>
          <h1>Pots you created or paid into</h1>
          <p className="lede">Found from the contract&apos;s events, read in chunks of 1,000 blocks. Each pot&apos;s state is read live.</p>
        </div>
        {onChain && splitPot && (
          <button type="button" className="btn secondary" disabled={scan.isFetching} onClick={() => scan.refetch()}>
            {scan.isFetching ? "Reading…" : "Refresh"}
          </button>
        )}
      </section>
      <div className="card flush">{body}</div>
      {scan.data && (
        <p className="fine">
          Scanned blocks {scan.data.fromBlock.toString()} to {scan.data.latest.toString()}.
          {scan.data.partial && ` Only the last ${FALLBACK_RANGE.toLocaleString("en-US")} blocks: the deploy block isn't set for this network, so older pots may be missing.`}
        </p>
      )}
    </main>
  );
}
