import type { Currency, FxEntry } from "./schemas.ts";

function lookupFx(entries: FxEntry[], date: string): number {
  const eligible = entries.filter((e) => e.date <= date);
  if (eligible.length === 0) {
    throw new Error(`no fx entry covers date ${date}`);
  }
  return eligible.reduce((a, b) => (a.date >= b.date ? a : b)).rate;
}

export function convert(
  amount: number,
  from: Currency,
  to: Currency,
  date: string,
  fx: { EUR_USD: FxEntry[] },
): number {
  if (from === to) return amount;
  const eurUsd = lookupFx(fx.EUR_USD, date);
  if (from === "EUR" && to === "USD") return amount * eurUsd;
  if (from === "USD" && to === "EUR") return amount / eurUsd;
  throw new Error(`unsupported conversion ${from}->${to}`);
}
