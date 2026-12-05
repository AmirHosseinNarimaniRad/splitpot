// Adapted from Aevum Starter Kit (MIT, PQA Labs), packages/aevum/src/contracts.ts at e87bcff.
import { parseAbi, type Address } from "viem";

/** tUSD8 on Aevum testnet: a USDC-style token (FiatTokenV2) with 6 decimals. */
export const TUSD8_ADDRESS: Address = "0x456569838f1d43009A91ebA4263147Afd7233483";
export const TUSD8_DECIMALS = 6;

export const erc20Abi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

/** tUSD8's issuer controls. A blacklisted payee can never receive a pot's payout. */
export const fiatTokenAbi = parseAbi([
  "function isBlacklisted(address account) view returns (bool)",
  "function paused() view returns (bool)",
]);

/** SplitPot.State, in contract order. */
export const POT_STATES = ["Open", "Completed", "Expired"] as const;
export type PotState = (typeof POT_STATES)[number];

/** ABI of contracts/src/SplitPot.sol. */
export const splitPotAbi = parseAbi([
  "struct PotView { address payee; uint256 share; uint32 seats; uint64 deadline; uint32 paidCount; bool completed; uint8 state; uint256 total; string title; }",
  "function token() view returns (address)",
  "function potCount() view returns (uint256)",
  "function totalHeld() view returns (uint256)",
  "function MIN_SEATS() view returns (uint32)",
  "function MAX_SEATS() view returns (uint32)",
  "function MIN_DURATION() view returns (uint64)",
  "function MAX_DURATION() view returns (uint64)",
  "function MAX_TITLE_BYTES() view returns (uint256)",
  "function hasPaid(uint256 potId, address payer) view returns (bool)",
  "function hasRefunded(uint256 potId, address payer) view returns (bool)",
  "function stateOf(uint256 potId) view returns (uint8)",
  "function getPot(uint256 potId) view returns (PotView)",
  "function getPayers(uint256 potId) view returns (address[] payers, bool[] refunded)",
  "function createPot(address payee, uint128 share, uint32 seats, uint64 deadline, string title) returns (uint256 potId)",
  "function pay(uint256 potId)",
  "function refund(uint256 potId)",
  "event PotCreated(uint256 indexed potId, address indexed creator, address indexed payee, uint256 share, uint32 seats, uint64 deadline, string title)",
  "event Paid(uint256 indexed potId, address indexed payer, uint32 paidCount)",
  "event Completed(uint256 indexed potId, address indexed payee, uint256 total)",
  "event Refunded(uint256 indexed potId, address indexed payer, uint256 amount)",
  "error ZeroToken()",
  "error PotNotFound(uint256 potId)",
  "error InvalidPayee()",
  "error InvalidShare()",
  "error InvalidSeats()",
  "error InvalidDeadline()",
  "error TitleTooLong()",
  "error NotOpen(uint256 potId)",
  "error AlreadyPaid(uint256 potId)",
  "error NotExpired(uint256 potId)",
  "error NotPayer(uint256 potId)",
  "error AlreadyRefunded(uint256 potId)",
  "error ReentrancyGuardReentrantCall()",
  "error SafeERC20FailedOperation(address token)",
]);
