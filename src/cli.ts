import { writeFileSync } from "node:fs";
import {
  loadRates, saveRates, loadSessions, saveSessions,
  loadExpenses, saveExpenses, loadFx, saveFx,
  loadDiscount, saveDiscount,
  nextSessionId, nextExpenseId,
} from "./store.ts";
import { CurrencySchema } from "./schemas.ts";
import { computeTotal } from "./total.ts";
import { renderInvoice } from "./invoice.ts";

export interface CliEnv {
  out: (s: string) => void;
  err: (s: string) => void;
  today: () => string;
  prompt: (question: string) => Promise<string>;
}

interface Parsed {
  positional: string[];
  flags: Record<string, string | true>;
}

function parseArgs(argv: string[]): Parsed {
  const positional: string[] = [];
  const flags: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function parseCurrency(s: string): "EUR" | "USD" {
  return CurrencySchema.parse(s);
}

export async function run(argv: string[], dataDir: string, env: CliEnv): Promise<number> {
  const [cmd, ...rest] = argv;
  if (!cmd) {
    env.err("usage: ledger <log|spend|rate|fx|discount|seed-phases|total|list|invoice> ...");
    return 2;
  }
  const { positional, flags } = parseArgs(rest);

  try {
    switch (cmd) {
      case "log": {
        const [hoursStr, phase, note] = positional;
        if (!hoursStr || !phase) throw new Error("log: <hours> <phase> [note] [--date YYYY-MM-DD]");
        const hoursNum = Number(hoursStr);
        if (!Number.isFinite(hoursNum) || hoursNum <= 0) {
          throw new Error("log: hours must be a positive number (negative adjustments must be edited into sessions.json by hand)");
        }
        const date = (typeof flags.date === "string" ? flags.date : undefined) ?? env.today();
        const sessions = loadSessions(dataDir);
        sessions.push({
          id: nextSessionId(sessions),
          date,
          hours: hoursNum,
          phase,
          ...(note ? { note } : {}),
        });
        saveSessions(dataDir, sessions);
        env.out(`logged ${hoursStr}h in "${phase}" on ${date}`);
        return 0;
      }
      case "spend": {
        const [amountStr, currencyStr, vendor, note] = positional;
        if (!amountStr || !currencyStr || !vendor) {
          throw new Error("spend: <amount> <currency> <vendor> [note] [--no-reimburse]");
        }
        const expenses = loadExpenses(dataDir);
        expenses.push({
          id: nextExpenseId(expenses),
          date: (typeof flags.date === "string" ? flags.date : undefined) ?? env.today(),
          vendor,
          amount: Number(amountStr),
          currency: parseCurrency(currencyStr),
          reimbursable: !flags["no-reimburse"],
          ...(note ? { note } : {}),
        });
        saveExpenses(dataDir, expenses);
        env.out(`recorded ${amountStr} ${currencyStr} to ${vendor}`);
        return 0;
      }
      case "rate": {
        const [amountStr, currencyStr] = positional;
        const from = typeof flags.from === "string" ? flags.from : undefined;
        const category = typeof flags.category === "string" ? flags.category : "default";
        if (!amountStr || !currencyStr || !from) {
          throw new Error("rate: <amount> <currency> --from YYYY-MM-DD [--category <name>]");
        }
        const rates = loadRates(dataDir);
        rates.push({
          effective: from,
          amount: Number(amountStr),
          currency: parseCurrency(currencyStr),
          category,
        });
        saveRates(dataDir, rates);
        env.out(`rate set: ${amountStr} ${currencyStr} effective ${from} (category: ${category})`);
        return 0;
      }
      case "fx": {
        const [pair, rateStr] = positional;
        const date = typeof flags.date === "string" ? flags.date : undefined;
        if (pair !== "EUR_USD" || !rateStr || !date) {
          throw new Error("fx: EUR_USD <rate> --date YYYY-MM-DD");
        }
        const fx = loadFx(dataDir);
        fx.EUR_USD.push({ date, rate: Number(rateStr) });
        saveFx(dataDir, fx);
        env.out(`fx EUR_USD = ${rateStr} on ${date}`);
        return 0;
      }
      case "seed-phases": {
        const sessions = loadSessions(dataDir);
        for (;;) {
          const phase = (await env.prompt("phase (blank to end): ")).trim();
          if (!phase) break;
          const hoursStr = (await env.prompt("hours: ")).trim();
          const date = (await env.prompt("date (YYYY-MM-DD): ")).trim();
          const note = (await env.prompt("note (optional): ")).trim();
          sessions.push({
            id: nextSessionId(sessions),
            date,
            hours: Number(hoursStr),
            phase,
            ...(note ? { note } : {}),
          });
        }
        saveSessions(dataDir, sessions);
        env.out(`seed-phases: wrote ${sessions.length} total session(s)`);
        return 0;
      }
      case "discount": {
        const [percentStr, ...labelParts] = positional;
        if (!percentStr || labelParts.length === 0) {
          throw new Error("discount: <percent> <label>");
        }
        const percent = Number(percentStr);
        if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
          throw new Error(`discount: percent must be 0-100 (got ${percentStr})`);
        }
        const label = labelParts.join(" ");
        saveDiscount(dataDir, { percent, label });
        env.out(`discount set: ${percent}% (${label})`);
        return 0;
      }
      case "total": {
        const displayCurrency = flags.usd ? "USD" : "EUR";
        const data = {
          rates: loadRates(dataDir),
          sessions: loadSessions(dataDir),
          expenses: loadExpenses(dataDir),
          fx: loadFx(dataDir),
        };
        const result = computeTotal(data, {
          displayCurrency,
          byPhase: !!flags["by-phase"],
          from: typeof flags.from === "string" ? flags.from : undefined,
          to: typeof flags.to === "string" ? flags.to : undefined,
          discount: loadDiscount(dataDir),
        });
        env.out(`labor (list): ${result.labor.toFixed(2)} ${displayCurrency}`);
        if (result.discountAmount !== undefined) {
          env.out(`discount (${result.discountLabel} ${result.discountPercent}%): -${result.discountAmount.toFixed(2)} ${displayCurrency}`);
          env.out(`labor (after discount): ${(result.laborAfterDiscount ?? result.labor).toFixed(2)} ${displayCurrency}`);
        }
        env.out(`expenses: ${result.expenses.toFixed(2)} ${displayCurrency}`);
        env.out(`owed: ${result.owed.toFixed(2)} ${displayCurrency}`);
        if (result.byPhase) {
          env.out("by phase (list rate):");
          for (const [phase, amount] of Object.entries(result.byPhase)) {
            env.out(`  ${phase}: ${amount.toFixed(2)} ${displayCurrency}`);
          }
        }
        return 0;
      }
      case "list": {
        const [kind] = positional;
        if (!kind) throw new Error("list: <sessions|expenses|rates|fx>");
        if (kind === "sessions") {
          for (const s of loadSessions(dataDir)) {
            env.out(`${s.id}  ${s.date}  ${s.hours}h  ${s.phase}${s.note ? "  - " + s.note : ""}`);
          }
        } else if (kind === "expenses") {
          for (const e of loadExpenses(dataDir)) {
            env.out(`${e.id}  ${e.date}  ${e.amount} ${e.currency}  ${e.vendor}${e.reimbursable ? "" : "  (non-reimbursable)"}`);
          }
        } else if (kind === "rates") {
          for (const r of loadRates(dataDir)) env.out(`${r.effective}  ${r.amount} ${r.currency}  [${r.category}]`);
        } else if (kind === "fx") {
          for (const f of loadFx(dataDir).EUR_USD) env.out(`EUR_USD  ${f.date}  ${f.rate}`);
        } else {
          throw new Error(`list: unknown kind ${kind}`);
        }
        return 0;
      }
      case "invoice": {
        const displayCurrency = flags.usd ? "USD" : "EUR";
        const data = {
          rates: loadRates(dataDir),
          sessions: loadSessions(dataDir),
          expenses: loadExpenses(dataDir),
          fx: loadFx(dataDir),
        };
        const result = computeTotal(data, {
          displayCurrency,
          byPhase: true,
          from: typeof flags.from === "string" ? flags.from : undefined,
          to: typeof flags.to === "string" ? flags.to : undefined,
          discount: loadDiscount(dataDir),
        });
        const md = renderInvoice(result, {
          date: env.today(),
          currency: displayCurrency,
          range: {
            from: typeof flags.from === "string" ? flags.from : undefined,
            to: typeof flags.to === "string" ? flags.to : undefined,
          },
          byPhaseHours: result.byPhaseHours,
          expenseItems: result.expenseItems,
        });
        if (flags.out) {
          if (typeof flags.out !== "string") throw new Error("--out requires a path");
          writeFileSync(flags.out, md, "utf8");
          env.out(`wrote invoice to ${flags.out}`);
        } else {
          env.out(md);
        }
        return 0;
      }
      default:
        env.err(`unknown command: ${cmd}`);
        return 2;
    }
  } catch (e: unknown) {
    env.err(e instanceof Error ? e.message : String(e));
    return 1;
  }
}
