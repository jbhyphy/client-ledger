import { lookupRate } from "./rates.ts";
import { convert } from "./fx.ts";
import type { Currency, Discount, Rate, Session, Expense, FxEntry } from "./schemas.ts";

export interface TotalOptions {
  displayCurrency: Currency;
  byPhase?: boolean;
  from?: string;
  to?: string;
  discount?: Discount | null;
}

export interface ExpenseItem {
  date: string;
  vendor: string;
  note: string;
  amount: number;
}

export interface TotalResult {
  labor: number;
  expenses: number;
  owed: number;
  byPhase?: Record<string, number>;
  byPhaseHours?: Record<string, number>;
  expenseItems?: ExpenseItem[];
  discountPercent?: number;
  discountLabel?: string;
  discountAmount?: number;
  laborAfterDiscount?: number;
}

interface LedgerData {
  rates: Rate[];
  sessions: Session[];
  expenses: Expense[];
  fx: { EUR_USD: FxEntry[] };
}

function inRange(date: string, from?: string, to?: string): boolean {
  if (from && date < from) return false;
  if (to && date > to) return false;
  return true;
}

export function computeTotal(data: LedgerData, opts: TotalOptions): TotalResult {
  const { displayCurrency, byPhase, from, to, discount } = opts;
  let labor = 0;
  const byPhaseMap: Record<string, number> = {};
  const byPhaseHoursMap: Record<string, number> = {};

  for (const s of data.sessions) {
    if (!inRange(s.date, from, to)) continue;
    const rate = lookupRate(data.rates, s.date, s.phase);
    const native = s.hours * rate.amount;
    const display = convert(native, rate.currency, displayCurrency, s.date, data.fx);
    labor += display;
    if (byPhase) {
      byPhaseMap[s.phase] = (byPhaseMap[s.phase] ?? 0) + display;
      byPhaseHoursMap[s.phase] = (byPhaseHoursMap[s.phase] ?? 0) + s.hours;
    }
  }

  let expenses = 0;
  const expenseItems: ExpenseItem[] = [];
  for (const e of data.expenses) {
    if (!e.reimbursable) continue;
    if (!inRange(e.date, from, to)) continue;
    const display = convert(e.amount, e.currency, displayCurrency, e.date, data.fx);
    expenses += display;
    if (byPhase) {
      expenseItems.push({ date: e.date, vendor: e.vendor, note: e.note ?? "", amount: display });
    }
  }

  const discountAmount = discount ? labor * (discount.percent / 100) : 0;
  const laborAfterDiscount = labor - discountAmount;
  const owed = laborAfterDiscount + expenses;

  const result: TotalResult = { labor, expenses, owed };
  if (byPhase) {
    result.byPhase = byPhaseMap;
    result.byPhaseHours = byPhaseHoursMap;
    result.expenseItems = expenseItems;
  }
  if (discount) {
    result.discountPercent = discount.percent;
    result.discountLabel = discount.label;
    result.discountAmount = discountAmount;
    result.laborAfterDiscount = laborAfterDiscount;
  }
  return result;
}
