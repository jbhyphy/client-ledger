import type { Rate } from "./schemas.ts";

/**
 * Look up the rate active on `date` for `category`.
 * If no category-specific rate is found, falls back to the "default" category.
 * Throws if neither category nor default has any covering rate.
 */
export function lookupRate(rates: Rate[], date: string, category: string = "default"): Rate {
  const tryCategory = (cat: string): Rate | null => {
    const eligible = rates.filter((r) => r.effective <= date && r.category === cat);
    if (eligible.length === 0) return null;
    return eligible.reduce((a, b) => (a.effective >= b.effective ? a : b));
  };

  const specific = tryCategory(category);
  if (specific) return specific;

  if (category !== "default") {
    const fallback = tryCategory("default");
    if (fallback) return fallback;
  }

  throw new Error(
    `no rate covers date ${date} (category=${category}, earliest rate: ${rates[0]?.effective ?? "<none>"})`,
  );
}
