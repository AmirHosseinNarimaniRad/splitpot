// Adapted from Aevum Starter Kit (MIT, PQA Labs), web/src/lib/errors.ts at e87bcff.
import {
  BaseError,
  ChainMismatchError,
  ContractFunctionRevertedError,
  HttpRequestError,
  InsufficientFundsError,
  TimeoutError,
  UserRejectedRequestError,
} from "viem";

/** Every SplitPot revert, in plain English. Each one means nothing was charged. */
const SPLITPOT_ERRORS: Record<string, string> = {
  PotNotFound: "This pot doesn't exist on this network. Check the pot number and the network.",
  InvalidPayee: "The payee can't be the zero address, the SplitPot contract or the token contract.",
  InvalidShare: "The share must be more than zero.",
  InvalidSeats: "A pot needs between 2 and 100 seats.",
  InvalidDeadline: "The deadline must be between 10 minutes and 30 days from now. Pick another time and try again.",
  TitleTooLong: "The title can be at most 64 bytes.",
  NotOpen: "This pot is closed: it's full or its deadline has passed. Nothing was charged.",
  AlreadyPaid: "You've already paid into this pot. Each address pays once.",
  NotExpired: "Refunds open at the deadline, and only for pots that didn't fill.",
  NotPayer: "Only addresses that paid into this pot can withdraw.",
  AlreadyRefunded: "You've already withdrawn your share.",
  SafeERC20FailedOperation: "The token refused the transfer. Nothing was charged.",
  ReentrancyGuardReentrantCall: "The transaction tried to call SplitPot again in the middle of a call. It was stopped.",
};

/** Revert strings from tUSD8 (a FiatToken v2), matched loosely. */
const TOKEN_REASONS: [RegExp, string][] = [
  [/exceeds allowance|insufficient allowance/i, "The approval is lower than one share. Approve one share, then pay."],
  [/exceeds balance|insufficient balance/i, "Not enough tUSD8 in your wallet for one share."],
  [/paused/i, "The tUSD8 issuer has paused all transfers. Nothing was charged. Try again later."],
  [/blacklisted/i, "The tUSD8 issuer has blacklisted one of the addresses in this transfer, so it can't go through."],
];

/** Turns wallet / RPC / revert errors into one sentence a user can act on. */
export function explain(error: unknown): string {
  if (!(error instanceof Error)) return "Something went wrong. Try again.";
  const all = fullMessage(error);
  // MetaMask won't add a network whose RPC URL another saved network already uses.
  const dup = /same RPC endpoint as existing network for chain \w+ \('([^']*)'\)/.exec(all);
  if (dup) return `Your wallet already has a network ("${dup[1]}") using the same RPC address. Edit or remove that network in your wallet, then try again.`;
  if (error instanceof BaseError) {
    if (error.walk((e) => e instanceof UserRejectedRequestError)) return "You cancelled the request in your wallet. Nothing was sent.";
    if (error.walk((e) => e instanceof ChainMismatchError)) return "Your wallet is on another network. Switch networks and try again.";
    if (error.walk((e) => e instanceof InsufficientFundsError) || /insufficient funds/i.test(all))
      return "Not enough tQDAY for gas. Get some from the faucet.";
    const revert = error.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName;
      const message = name ? SPLITPOT_ERRORS[name] : undefined;
      if (message) return message;
      const reason = revert.reason ?? "";
      for (const [re, text] of TOKEN_REASONS) if (re.test(reason)) return text;
      if (reason) return `The transaction would fail: ${reason}. Nothing was sent.`;
      return "The transaction would fail, so it wasn't sent. Reload the page and check the pot's state.";
    }
    for (const [re, text] of TOKEN_REASONS) if (re.test(all)) return text;
    if (/nonce too low|replacement transaction underpriced/i.test(all))
      return "Your wallet has another transaction pending. Wait for it, or reset the account's activity in your wallet, then try again.";
    if (error.walk((e) => e instanceof TimeoutError || e instanceof HttpRequestError))
      return "The network didn't answer. Check your connection and try again; the RPC may be busy.";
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
