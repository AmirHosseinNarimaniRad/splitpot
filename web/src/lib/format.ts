// Adapted from Aevum Starter Kit (MIT, PQA Labs), web/src/lib/order.ts at e87bcff.
import { formatUnits } from "viem";

/** 0x1234…abcd */
export function short(value: string, head = 6, tail = 4): string {
  return value.length > head + tail + 1 ? `${value.slice(0, head)}…${value.slice(-tail)}` : value;
}

/** Unix seconds → "2026-12-09 18:00 UTC" (ISO 8601 date and time, always UTC). */
export function formatUtc(seconds: number | bigint, withSeconds = false): string {
  const iso = new Date(Number(seconds) * 1000).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, withSeconds ? 19 : 16)} UTC`;
}

/** A number of seconds as "2d 4h", "3h 12m", "5m 09s" or "42s". */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${String(sec).padStart(2, "0")}s`;
  return `${sec}s`;
}

/** Token amount with its symbol, without trailing zeros: "12.5 tUSD8". */
export function formatAmount(value: bigint, decimals: number, symbol: string): string {
  return `${formatUnits(value, decimals)} ${symbol}`;
}

/** UTF-8 length, the way the contract counts the title. */
export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}
