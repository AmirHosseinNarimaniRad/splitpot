// Adapted from Aevum Starter Kit (MIT, PQA Labs), web/src/lib/errors.ts at e87bcff.
import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError } from "viem";

const SPLITPOT_ERRORS: Record<string, string> = {
  PotNotFound: "This pot doesn't exist on this network.",
  InvalidPayee: "The payee can't be the zero address, the SplitPot contract or the token contract.",
  InvalidShare: "The share must be more than zero.",
  InvalidSeats: "A pot needs between 2 and 100 seats.",
  InvalidDeadline: "The deadline must be between 10 minutes and 30 days from now.",
  TitleTooLong: "The title can be at most 64 bytes.",
  NotOpen: "This pot is closed: it's full or its deadline has passed. Nothing was charged.",
  AlreadyPaid: "You've already paid into this pot.",
  NotExpired: "Refunds open at the deadline, and only for pots that didn't fill.",
  NotPayer: "Only addresses that paid into this pot can withdraw.",
  AlreadyRefunded: "You've already withdrawn your share.",
};

/** Turns wallet / RPC / revert errors into one sentence a user can act on. */
export function explain(error: unknown): string {
  if (!(error instanceof Error)) return "Something went wrong. Try again.";
  // MetaMask won't add a network whose RPC URL another saved network already uses.
  const dup = /same RPC endpoint as existing network for chain \w+ \('([^']*)'\)/.exec(fullMessage(error));
  if (dup) return `Your wallet already has a network ("${dup[1]}") using the same RPC address. Edit or remove that network in your wallet, then try again.`;
  if (error instanceof BaseError) {
    if (error.walk((e) => e instanceof UserRejectedRequestError)) return "You cancelled the request in your wallet. Nothing was sent.";
    const revert = error.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName;
      const message = name ? SPLITPOT_ERRORS[name] : undefined;
      if (message) return message;
      const reason = revert.reason ?? "";
      if (/exceeds balance|insufficient/i.test(reason)) return "Not enough tUSD8 in your wallet for one share.";
      if (/allowance/i.test(reason)) return "The approval is lower than one share. Approve again.";
      if (reason) return reason;
    }
    if (/insufficient funds/i.test(error.message)) return "Not enough tQDAY for gas. Get some from the faucet.";
    return error.shortMessage;
  }
  return error.message;
}

/** Wallet errors often hide the real reason in `cause` or `data.cause`. */
function fullMessage(error: unknown, depth = 0): string {
  if (!error || typeof error !== "object" || depth > 5) return "";
  const e = error as { message?: unknown; details?: unknown; cause?: unknown; data?: { cause?: unknown; message?: unknown } };
  return [e.message, e.details, e.data?.message, fullMessage(e.cause, depth + 1), fullMessage(e.data?.cause, depth + 1)]
    .filter((m) => typeof m === "string" && m)
    .join(" | ");
}
