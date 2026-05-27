import type { Currency } from "./schemas.ts";
import type { TotalResult } from "./total.ts";

interface InvoiceConfig {
  /** Who's billing (your name / company) */
  from?: string;
  /** Free-text under the from name (e.g. "Independent developer · Italy") */
  fromSub?: string;
  /** Bill-to name (override per-invoice if needed) */
  billTo?: string;
  /** Free-text under the bill-to name */
  billToSub?: string;
  /** Optional "What's included" paragraph in the footer */
  includedBlurb?: string;
  /** Payment terms paragraph */
  paymentTerms?: string;
  /** Friendly sign-off (e.g., "Thank you." / "_Thank you — grazie._") */
  signoff?: string;
  /** Plain-language labels per phase key; falls back to the raw phase name */
  phaseLabels?: Record<string, string>;
}

interface InvoiceMeta {
  date: string;
  currency: Currency;
  range: { from?: string; to?: string };
  byPhaseHours?: Record<string, number>;
  expenseItems?: Array<{ date: string; vendor: string; note: string; amount: number }>;
  config?: InvoiceConfig;
}

// Continental monetary formatting: '.' thousands separator, ',' decimal.
function fmtMoney(n: number, currency: Currency): string {
  const symbol = currency === "EUR" ? "€" : currency === "USD" ? "$" : "";
  const rounded = Math.round(n * 100 + Math.sign(n) * 1e-6) / 100;
  const fixed = Math.abs(rounded).toFixed(2);
  const [intPart, decPart] = fixed.split(".");
  const withSep = intPart!.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const sign = rounded < 0 ? "-" : "";
  return `${sign}${symbol}${withSep},${decPart}`;
}

function fmtHours(h: number): string {
  return Number.isInteger(h) ? String(h) : String(Math.round(h * 100) / 100);
}

export function renderInvoice(total: TotalResult, meta: InvoiceMeta): string {
  const { date, currency, range } = meta;
  const config = meta.config ?? {};
  const phaseLabels = config.phaseLabels ?? {};
  const phaseLabel = (phase: string): string => phaseLabels[phase] ?? phase;

  const byPhaseHours = meta.byPhaseHours ?? total.byPhaseHours ?? {};
  const expenseItems = meta.expenseItems ?? total.expenseItems ?? [];

  const money = (n: number): string => fmtMoney(n, currency);

  const invoiceNumber = `INV-${date}`;
  const period = range.from || range.to
    ? `${range.from ?? "(open)"} → ${range.to ?? "(open)"}`
    : "All work to date";

  const from = config.from ?? "[Your name]";
  const fromSub = config.fromSub ?? "";
  const billTo = config.billTo ?? "[Client name]";
  const billToSub = config.billToSub ?? "";

  const lines: string[] = [
    "# Invoice",
    "",
    `**Invoice no.** ${invoiceNumber}  `,
    `**Date:** ${date}  `,
    `**Billing period:** ${period}  `,
    `**Currency:** ${currency}`,
    "",
    "| From | Bill To |",
    "| --- | --- |",
    `| **${from}** | **${billTo}** |`,
    `| ${fromSub} | ${billToSub} |`,
    "",
    "---",
    "",
    "## Professional services",
    "",
    "| Description | Hours | Amount |",
    "| --- | ---: | ---: |",
  ];

  if (total.byPhase) {
    for (const [phase, amount] of Object.entries(total.byPhase)) {
      const hours = byPhaseHours[phase];
      const hoursCell = hours !== undefined ? fmtHours(hours) : "—";
      lines.push(`| ${phaseLabel(phase)} | ${hoursCell} | ${money(amount)} |`);
    }
  }

  lines.push("", `**Subtotal (list rate):** ${money(total.labor)}  `);

  if (total.discountAmount !== undefined && total.discountPercent !== undefined) {
    const label = total.discountLabel ?? "Discount";
    lines.push(
      `**${label} discount (${total.discountPercent}%):** −${money(total.discountAmount)}  `,
      `**Labor after discount:** ${money(total.laborAfterDiscount ?? total.labor)}`,
    );
  }

  lines.push("", "---", "", "## Reimbursable expenses", "");

  if (expenseItems.length > 0) {
    lines.push("| Date | Vendor | Note | Amount |", "| --- | --- | --- | ---: |");
    for (const e of expenseItems) {
      const note = e.note ? e.note.replace(/\|/g, "\\|") : "";
      lines.push(`| ${e.date} | ${e.vendor} | ${note} | ${money(e.amount)} |`);
    }
    lines.push("", `**Expenses subtotal:** ${money(total.expenses)}`);
  } else if (total.expenses > 0) {
    lines.push(`**Expenses subtotal:** ${money(total.expenses)}`);
  } else {
    lines.push("_No reimbursable expenses for this period._");
  }

  lines.push(
    "",
    "---",
    "",
    `<div class="total-due"><span class="total-due-label">Total owed</span><span class="total-due-amount">${money(total.owed)}</span></div>`,
    "",
    "---",
  );

  if (config.includedBlurb) {
    lines.push("", "### What's included", "", config.includedBlurb);
  }
  if (config.paymentTerms) {
    lines.push("", "### Payment terms", "", config.paymentTerms);
  }
  if (config.signoff) {
    lines.push("", config.signoff);
  }

  return lines.join("\n") + "\n";
}
