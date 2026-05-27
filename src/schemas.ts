import { z } from "zod";

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const CurrencySchema = z.enum(["EUR", "USD"]);
export type Currency = z.infer<typeof CurrencySchema>;

export const RateSchema = z.object({
  effective: z.string().regex(dateRegex),
  amount: z.number().positive(),
  currency: CurrencySchema,
  category: z.string().min(1).default("default"),
});
export type Rate = z.infer<typeof RateSchema>;

export const SessionSchema = z.object({
  id: z.string().regex(/^s_\d+$/),
  date: z.string().regex(dateRegex),
  hours: z.number().refine((v) => v !== 0, "hours must be non-zero"),
  phase: z.string().min(1),
  note: z.string().optional(),
});
export type Session = z.infer<typeof SessionSchema>;

export const ExpenseSchema = z.object({
  id: z.string().regex(/^e_\d+$/),
  date: z.string().regex(dateRegex),
  vendor: z.string().min(1),
  amount: z.number().positive(),
  currency: CurrencySchema,
  reimbursable: z.boolean().default(true),
  note: z.string().optional(),
});
export type Expense = z.infer<typeof ExpenseSchema>;

export const FxEntrySchema = z.object({
  date: z.string().regex(dateRegex),
  rate: z.number().positive(),
});
export type FxEntry = z.infer<typeof FxEntrySchema>;

export const DiscountSchema = z.object({
  percent: z.number().min(0).max(100),
  label: z.string().min(1),
});
export type Discount = z.infer<typeof DiscountSchema>;

export const RatesFileSchema = z.object({ rates: z.array(RateSchema) });
export const SessionsFileSchema = z.object({ sessions: z.array(SessionSchema) });
export const ExpensesFileSchema = z.object({ expenses: z.array(ExpenseSchema) });
export const FxFileSchema = z.object({ EUR_USD: z.array(FxEntrySchema) });
