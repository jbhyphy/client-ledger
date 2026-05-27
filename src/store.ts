import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  RatesFileSchema, SessionsFileSchema, ExpensesFileSchema, FxFileSchema,
  DiscountSchema,
  type Rate, type Session, type Expense, type FxEntry, type Discount,
} from "./schemas.ts";

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function writeJson(path: string, value: unknown): void {
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", "utf8");
}

export function loadRates(dir: string): Rate[] {
  return RatesFileSchema.parse(readJson(join(dir, "rates.json"))).rates;
}
export function saveRates(dir: string, rates: Rate[]): void {
  writeJson(join(dir, "rates.json"), { rates });
}

export function loadSessions(dir: string): Session[] {
  return SessionsFileSchema.parse(readJson(join(dir, "sessions.json"))).sessions;
}
export function saveSessions(dir: string, sessions: Session[]): void {
  writeJson(join(dir, "sessions.json"), { sessions });
}

export function loadExpenses(dir: string): Expense[] {
  return ExpensesFileSchema.parse(readJson(join(dir, "expenses.json"))).expenses;
}
export function saveExpenses(dir: string, expenses: Expense[]): void {
  writeJson(join(dir, "expenses.json"), { expenses });
}

export function loadFx(dir: string): { EUR_USD: FxEntry[] } {
  return FxFileSchema.parse(readJson(join(dir, "fx.json")));
}
export function saveFx(dir: string, fx: { EUR_USD: FxEntry[] }): void {
  writeJson(join(dir, "fx.json"), fx);
}

export function loadDiscount(dir: string): Discount | null {
  const path = join(dir, "discount.json");
  if (!existsSync(path)) return null;
  return DiscountSchema.parse(readJson(path));
}
export function saveDiscount(dir: string, discount: Discount): void {
  writeJson(join(dir, "discount.json"), discount);
}

function nextNumeric(ids: string[], prefix: string): string {
  const max = ids
    .map((id) => Number(id.slice(prefix.length)))
    .filter((n) => Number.isFinite(n))
    .reduce((a, b) => Math.max(a, b), 0);
  return `${prefix}${String(max + 1).padStart(3, "0")}`;
}

export function nextSessionId(sessions: Session[]): string {
  return nextNumeric(sessions.map((s) => s.id), "s_");
}
export function nextExpenseId(expenses: Expense[]): string {
  return nextNumeric(expenses.map((e) => e.id), "e_");
}
