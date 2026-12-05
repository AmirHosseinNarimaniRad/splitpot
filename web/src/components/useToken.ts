"use client";
// Adapted from Aevum Starter Kit (MIT, PQA Labs), web/src/components/useToken.ts at e87bcff.

import { erc20Abi, TUSD8_ADDRESS } from "@aevum-kit/aevum";
import { splitPotAbi } from "@aevum-kit/aevum";
import type { Address } from "viem";
import { useReadContract, useReadContracts } from "wagmi";
import { useNetwork } from "@/lib/network";

/**
 * The payment token. Read from SplitPot.token() when SplitPot is configured (works for the
 * local MockUSD8 too); otherwise tUSD8 on Aevum.
 */
export function useToken() {
  const { net } = useNetwork();
  const appChain = net.chain;
  const splitPotAddress = net.splitPot;
  const fromSplitPot = useReadContract({
    address: splitPotAddress,
    abi: splitPotAbi,
    functionName: "token",
    chainId: appChain.id,
    query: { enabled: Boolean(splitPotAddress) },
  });
  const address: Address | undefined = fromSplitPot.data ?? (net.key === "local" ? undefined : TUSD8_ADDRESS);
  const meta = useReadContracts({
    contracts: address
      ? [
          { address, abi: erc20Abi, functionName: "decimals", chainId: appChain.id },
          { address, abi: erc20Abi, functionName: "symbol", chainId: appChain.id },
        ]
      : [],
    query: { enabled: Boolean(address) },

  });
  const decimals = (meta.data?.[0]?.result as number | undefined) ?? 6;
  const symbol = (meta.data?.[1]?.result as string | undefined) ?? "tUSD8";
  return { address, decimals, symbol, isLoading: fromSplitPot.isLoading || meta.isLoading };
}
