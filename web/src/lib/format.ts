// Adapted from Aevum Starter Kit (MIT, PQA Labs), web/src/lib/order.ts at e87bcff.

/** 0x1234…abcd */
export function short(value: string, head = 6, tail = 4): string {
  return value.length > head + tail + 1 ? `${value.slice(0, head)}…${value.slice(-tail)}` : value;
}
