// Adapted from Aevum Starter Kit (MIT, PQA Labs), web/src/lib/env.ts at e87bcff.
import { isAddress, type Address, type Chain } from "viem";
import { aevumFork, aevumTestnet, localAnvil } from "@aevum-kit/aevum";

export type NetworkKey = "aevum" | "fork" | "local";

export interface Network {
  key: NetworkKey;
  /** Short name for the network switcher. */
  label: string;
  chain: Chain;
  /** SplitPot on this network, if deployed. */
  splitPot?: Address;
  /** Only scan events from this block onward (the My pots page). */
  deployBlock?: bigint;
  /** Explorer links only make sense on the real testnet. */
  hasExplorer: boolean;
}

const address = (v: string | undefined): Address | undefined => (v && isAddress(v.trim()) ? (v.trim() as Address) : undefined);
const block = (v: string | undefined): bigint | undefined => (v && /^\d+$/.test(v.trim()) ? BigInt(v.trim()) : undefined);

// NEXT_PUBLIC_* values must be written out in full so Next.js can inline them into the browser bundle.
const all: Record<NetworkKey, Network> = {
  aevum: {
    key: "aevum",
    label: "Aevum testnet",
    chain: aevumTestnet,
    splitPot: address(process.env.NEXT_PUBLIC_SPLITPOT_AEVUM),
    deployBlock: block(process.env.NEXT_PUBLIC_DEPLOY_BLOCK_AEVUM),
    hasExplorer: true,
  },
  fork: {
    key: "fork",
    label: "Local fork",
    chain: aevumFork,
    splitPot: address(process.env.NEXT_PUBLIC_SPLITPOT_FORK),
    deployBlock: block(process.env.NEXT_PUBLIC_DEPLOY_BLOCK_FORK),
    hasExplorer: false,
  },
  local: {
    key: "local",
    label: "Local anvil",
    chain: localAnvil,
    splitPot: address(process.env.NEXT_PUBLIC_SPLITPOT_LOCAL),
    deployBlock: undefined,
    hasExplorer: false,
  },
};

const requested = (process.env.NEXT_PUBLIC_NETWORKS ?? "aevum")
  .split(",")
  .map((k) => k.trim())
  .filter((k): k is NetworkKey => k in all);

/** The networks the app offers, in the order of NEXT_PUBLIC_NETWORKS. The first one is the default. */
export const networks: [Network, ...Network[]] = (() => {
  const keys = [...new Set(requested)];
  const list = (keys.length ? keys : (["aevum"] as NetworkKey[])).map((k) => all[k]);
  return list as [Network, ...Network[]];
})();

export const defaultNetwork = networks[0];

export function networkByChainId(chainId: number | undefined): Network | undefined {
  return networks.find((n) => n.chain.id === chainId);
}

export function networkByKey(key: string | null | undefined): Network | undefined {
  return networks.find((n) => n.key === key);
}

export const walletConnectProjectId = process.env.NEXT_PUBLIC_WC_PROJECT_ID || undefined;

/** Where the header's GitHub link points. Unset: the header shows no GitHub link. */
export const repoUrl: string | undefined = process.env.NEXT_PUBLIC_REPO_URL?.trim().replace(/\.git$|\/+$/g, "") || undefined;

/** The commit SplitPot was deployed from (full or short hash). The About page links the source at it. */
export const sourceCommit: string | undefined = /^[0-9a-f]{7,40}$/i.test(process.env.NEXT_PUBLIC_SOURCE_COMMIT?.trim() ?? "")
  ? process.env.NEXT_PUBLIC_SOURCE_COMMIT!.trim()
  : undefined;

/** The web faucet (tQDAY and tUSD8). The site picks the language itself. */
export const FAUCET_URL = "https://faucet.qday.info";
