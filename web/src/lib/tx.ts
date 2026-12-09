"use client";

import { useCallback, useEffect, useState } from "react";
import type { Abi, Address, ContractFunctionArgs, ContractFunctionName, Hash, TransactionReceipt } from "viem";
import { useAccount, usePublicClient, useWriteContract } from "wagmi";
import { explain } from "./errors";
import { useNetwork } from "./network";

export type TxPhase = "idle" | "simulating" | "signing" | "pending" | "done" | "failed";

export interface TxState {
  phase: TxPhase;
  hash?: Hash;
  error?: string;
}

export interface TxCall<abi extends Abi, name extends ContractFunctionName<abi, "nonpayable" | "payable">> {
  address: Address;
  abi: abi;
  functionName: name;
  args: ContractFunctionArgs<abi, "nonpayable" | "payable", name>;
}

/**
 * Sends one contract call on the app's network: simulate first (so a revert is explained
 * before the wallet opens), then sign, then wait for the receipt.
 * Returns the receipt, or undefined if anything failed (the reason is in `state.error`).
 */
export function useTx() {
  const { net } = useNetwork();
  const { address: account } = useAccount();
  const client = usePublicClient({ chainId: net.chain.id });
  const { writeContractAsync } = useWriteContract();
  const [state, setState] = useState<TxState>({ phase: "idle" });
  // A result belongs to the account that sent it. Clear it when the wallet switches account or network.
  useEffect(() => setState({ phase: "idle" }), [account, net.chain.id]);

  const send = useCallback(
    async <abi extends Abi, name extends ContractFunctionName<abi, "nonpayable" | "payable">>(
      call: TxCall<abi, name>,
    ): Promise<TransactionReceipt | undefined> => {
      if (!client || !account) {
        setState({ phase: "failed", error: "Connect your wallet first." });
        return undefined;
      }
      let hash: Hash | undefined;
      try {
        setState({ phase: "simulating" });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { request } = await client.simulateContract({ ...(call as any), account, chain: net.chain });
        setState({ phase: "signing" });
        hash = await writeContractAsync({ ...request, chainId: net.chain.id });
        setState({ phase: "pending", hash });
        const receipt = await client.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") {
          setState({ phase: "failed", hash, error: "The transaction reverted on-chain. Nothing changed." });
          return undefined;
        }
        setState({ phase: "done", hash });
        return receipt;
      } catch (e) {
        console.error("[tx]", call.functionName, e);
        setState({ phase: "failed", hash, error: explain(e) });
        return undefined;
      }
    },
    [account, client, net.chain, writeContractAsync],
  );

  const reset = useCallback(() => setState({ phase: "idle" }), []);
  const busy = state.phase === "simulating" || state.phase === "signing" || state.phase === "pending";
  return { state, send, reset, busy };
}

/** Button text while a transaction is in flight. */
export function busyLabel(phase: TxPhase): string | undefined {
  if (phase === "simulating") return "Checking…";
  if (phase === "signing") return "Confirm in your wallet…";
  if (phase === "pending") return "Waiting for the block…";
  return undefined;
}
