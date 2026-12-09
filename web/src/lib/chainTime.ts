"use client";

import { useEffect, useRef, useState } from "react";
import { useBlock } from "wagmi";
import { useNetwork } from "./network";

/**
 * "Now" as the chain sees it, in unix seconds: the latest block's timestamp, plus the seconds
 * that passed since that block arrived here. The browser clock is only used to measure that
 * short gap, never as the absolute time, so a wrong computer clock doesn't skew the countdown.
 * Undefined until the first block is read.
 */
export function useChainNow(): { now: number | undefined; blockNumber: bigint | undefined } {
  const { net } = useNetwork();
  // Poll with a query interval, not `watch`: wagmi restarts its block watcher on every render,
  // and this hook re-renders every second, so a watcher would never reach its first poll.
  const block = useBlock({ chainId: net.chain.id, query: { refetchInterval: 4000 } });
  const seen = useRef<{ number: bigint; timestamp: number; at: number } | undefined>(undefined);
  const [tick, setTick] = useState(0);

  const latest = block.data;
  if (latest && latest.number !== null && seen.current?.number !== latest.number) {
    seen.current = { number: latest.number, timestamp: Number(latest.timestamp), at: performance.now() };
  }

  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  void tick;

  const s = seen.current;
  const now = s ? s.timestamp + Math.floor((performance.now() - s.at) / 1000) : undefined;
  return { now, blockNumber: s?.number };
}
