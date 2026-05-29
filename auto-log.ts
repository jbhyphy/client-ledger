#!/usr/bin/env npx tsx
/**
 * auto-log.ts — heuristic auto-logger for a client ledger.
 *
 * Config-driven. Reads ledger/config.json for project root, watch paths, and
 * phase hints. Designed to be wired to a Stop hook in the project's
 * .claude/settings.json so it fires when a Claude Code session ends.
 *
 * Behavior:
 *   1. Find the most recent session date in sessions.json.
 *   2. For each calendar date between (last + 1) and yesterday:
 *      - Skip if that date already has ANY session entry (idempotency).
 *      - Look at git commits + file mod times in the configured watch paths.
 *      - If activity exists: estimate hours (window between first/last
 *        activity, capped 0.25h..9h, rounded to nearest 0.25h) and infer
 *        category from the dominant file-path pattern, then append.
 *   3. Never touches "today" (today's work is still in progress).
 *
 * Always exits 0 — never blocks the Stop hook. Logs decisions to
 * ledger/.auto-log.log for transparency.
 *
 * Run manually:  npx tsx auto-log.ts
 * Dry-run:       npx tsx auto-log.ts --dry-run
 */

import { execSync } from "child_process";
import { readFileSync, writeFileSync, appendFileSync, existsSync, statSync, readdirSync } from "fs";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const LEDGER_DIR = resolve(__dirname);
const CONFIG_PATH = join(LEDGER_DIR, "config.json");
const SESSIONS_PATH = join(LEDGER_DIR, "sessions.json");
const LOG_PATH = join(LEDGER_DIR, ".auto-log.log");

const DRY_RUN = process.argv.includes("--dry-run");
const CATCH_UP = process.argv.includes("--catch-up");
// If --catch-up is set, also process days that already have entries (including
// today) and append a "delta" session if git/file evidence shows more activity
// than has been logged so far. Use sparingly — only on demand.
const CATCH_UP_THRESHOLD_HOURS = 0.5;

type Config = {
  clientName?: string;
  projectRoot: string;
  watchPaths: string[];
  phaseHints: Record<string, string[]>;
  commitPhaseHints: Record<string, string[]>;
};

type Session = {
  id: string;
  date: string;
  hours: number;
  phase: string;
  note?: string;
};

type SessionsFile = { sessions: Session[] };

function log(msg: string): void {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  try { appendFileSync(LOG_PATH, line + "\n"); } catch { /* ignore */ }
}

function todayISO(): string { return new Date().toISOString().slice(0, 10); }

function addDays(iso: string, n: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function loadConfig(): Config {
  if (!existsSync(CONFIG_PATH)) {
    log(`config.json missing at ${CONFIG_PATH}; aborting`);
    process.exit(0);
  }
  return JSON.parse(readFileSync(CONFIG_PATH, "utf-8")) as Config;
}

function loadSessions(): SessionsFile {
  return JSON.parse(readFileSync(SESSIONS_PATH, "utf-8")) as SessionsFile;
}

function saveSessions(file: SessionsFile): void {
  writeFileSync(SESSIONS_PATH, JSON.stringify(file, null, 2) + "\n");
}

function nextId(existing: Session[]): () => string {
  const maxN = existing.reduce((m, s) => {
    const n = parseInt(s.id.replace(/^s_/, ""), 10);
    return Number.isFinite(n) && n > m ? n : m;
  }, 0);
  let cursor = maxN;
  return () => { cursor += 1; return `s_${String(cursor).padStart(3, "0")}`; };
}

function commitsForDate(projectRoot: string, date: string): { iso: string; msg: string }[] {
  try {
    const out = execSync(
      `git -C "${projectRoot}" log --since="${date} 00:00" --until="${date} 23:59" --pretty=format:'%cI|%s'`,
      { encoding: "utf-8" },
    );
    return out.split("\n").filter(Boolean).map((line) => {
      const [iso, ...rest] = line.split("|");
      return { iso: iso ?? "", msg: rest.join("|") };
    });
  } catch {
    return [];
  }
}

function modifiedFilesForDate(projectRoot: string, watchPaths: string[], date: string): { path: string; mtimeIso: string }[] {
  const out: { path: string; mtimeIso: string }[] = [];
  const dayStart = new Date(date + "T00:00:00Z").getTime();
  const dayEnd = new Date(date + "T23:59:59Z").getTime();
  const roots = watchPaths.map((p) => resolve(projectRoot, p));
  function walk(dir: string): void {
    let entries: ReturnType<typeof readdirSync>;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith(".") || e.name === "node_modules" || e.name === ".next") continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        try {
          const st = statSync(p);
          const m = st.mtime.getTime();
          if (m >= dayStart && m <= dayEnd) out.push({ path: p, mtimeIso: st.mtime.toISOString() });
        } catch { /* ignore */ }
      }
    }
  }
  for (const r of roots) walk(r);
  return out;
}

function inferCategory(config: Config, files: string[], commitMsgs: string[]): string {
  const scores: Record<string, number> = {};
  for (const phase of Object.keys(config.phaseHints)) scores[phase] = 0;
  if (!("default" in scores)) scores.default = 0;
  for (const f of files) {
    const low = f.toLowerCase();
    let matched = false;
    for (const [phase, patterns] of Object.entries(config.phaseHints)) {
      for (const p of patterns) {
        if (low.includes(p.toLowerCase())) {
          scores[phase] = (scores[phase] ?? 0) + 2;
          matched = true;
          break;
        }
      }
    }
    if (!matched) scores.default = (scores.default ?? 0) + 0.5;
  }
  for (const m of commitMsgs) {
    const low = m.toLowerCase();
    for (const [phase, patterns] of Object.entries(config.commitPhaseHints)) {
      if (patterns.some((p) => low.startsWith(p))) scores[phase] = (scores[phase] ?? 0) + 1.5;
    }
  }
  const ordered = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const top = ordered[0];
  return top && top[1] > 0 ? top[0] : "default";
}

function estimateHours(files: { mtimeIso: string }[], commits: { iso: string }[]): number {
  const stamps: number[] = [];
  for (const f of files) stamps.push(new Date(f.mtimeIso).getTime());
  for (const c of commits) if (c.iso) stamps.push(new Date(c.iso).getTime());
  if (stamps.length === 0) return 0;
  if (stamps.length === 1) return 0.25;
  stamps.sort((a, b) => a - b);
  const first = stamps[0]!;
  const last = stamps[stamps.length - 1]!;
  const spanHours = (last - first) / 1000 / 60 / 60;
  let rounded = Math.round(spanHours * 4) / 4;
  if (rounded < 0.25) rounded = 0.25;
  if (rounded > 9) rounded = 9;
  return rounded;
}

function buildNote(files: { path: string }[], commits: { msg: string }[]): string {
  const top = commits.slice(0, 3).map((c) => c.msg).filter(Boolean);
  const summary = top.length > 0
    ? top.join(" | ")
    : `${files.length} files modified across ${new Set(files.map((f) => f.path.split("/").slice(-2).join("/"))).size} dirs`;
  return `auto-logged (${commits.length} commits, ${files.length} file mods): ${summary}`.slice(0, 600);
}

function main(): void {
  if (!existsSync(SESSIONS_PATH)) {
    log("sessions.json missing; aborting");
    return;
  }
  const config = loadConfig();
  const projectRoot = resolve(LEDGER_DIR, config.projectRoot);
  const file = loadSessions();
  const today = todayISO();
  const latestDate = file.sessions.reduce((m, s) => (s.date > m ? s.date : m), "1970-01-01");
  const existingDates = new Set(file.sessions.map((s) => s.date));
  const idGen = nextId(file.sessions);

  log(`auto-log starting. project=${projectRoot}. latest=${latestDate}. today=${today}. catchUp=${CATCH_UP}`);

  // Sum existing hours per date so --catch-up can compute a delta.
  const loggedHoursPerDate = new Map<string, number>();
  for (const s of file.sessions) {
    loggedHoursPerDate.set(s.date, (loggedHoursPerDate.get(s.date) ?? 0) + s.hours);
  }

  const additions: Session[] = [];
  // Normal mode: walk forward from (latest + 1) up to (but not including) today.
  // Catch-up mode: include today AND walk back up to 7 days so already-logged
  // days get re-evaluated for unlogged deltas (handles "I worked more than the
  // single auto-entry captured" cases).
  const sevenDaysAgo = addDays(today, -7);
  let cursor = CATCH_UP && sevenDaysAgo < latestDate
    ? sevenDaysAgo
    : addDays(latestDate, 1);
  const endExclusive = CATCH_UP ? addDays(today, 1) : today;
  while (cursor < endExclusive) {
    const dateHasEntries = existingDates.has(cursor);
    if (dateHasEntries && !CATCH_UP) { cursor = addDays(cursor, 1); continue; }
    const commits = commitsForDate(projectRoot, cursor);
    const files = modifiedFilesForDate(projectRoot, config.watchPaths, cursor);
    if (commits.length === 0 && files.length === 0) { cursor = addDays(cursor, 1); continue; }
    const evidenceHours = estimateHours(files, commits);
    const alreadyLogged = loggedHoursPerDate.get(cursor) ?? 0;
    let hours = evidenceHours;
    let notePrefix = "auto-logged";
    if (dateHasEntries) {
      const delta = evidenceHours - alreadyLogged;
      if (delta < CATCH_UP_THRESHOLD_HOURS) {
        log(`skip ${cursor}: catch-up delta ${delta.toFixed(2)}h below threshold`);
        cursor = addDays(cursor, 1);
        continue;
      }
      hours = Math.round(delta * 4) / 4;
      notePrefix = `auto-logged (catch-up Δ; ${alreadyLogged}h prior)`;
    }
    const phase = inferCategory(config, files.map((f) => f.path), commits.map((c) => c.msg));
    const note = `${notePrefix} (${commits.length} commits, ${files.length} file mods): ${(commits.slice(0, 3).map((c) => c.msg).filter(Boolean).join(" | ")) || `${files.length} files`}`.slice(0, 600);
    const entry: Session = {
      id: idGen(),
      date: cursor,
      hours,
      phase,
      note,
    };
    additions.push(entry);
    log(`would add ${entry.id} ${cursor} ${hours}h ${phase} — ${commits.length}c/${files.length}f${dateHasEntries ? " [catch-up]" : ""}`);
    cursor = addDays(cursor, 1);
  }

  if (additions.length === 0) { log("nothing to add"); return; }
  if (DRY_RUN) { log(`dry-run: would have appended ${additions.length} session(s)`); return; }
  file.sessions.push(...additions);
  saveSessions(file);
  log(`appended ${additions.length} session(s): ${additions.map((a) => a.id).join(", ")}`);
}

try { main(); } catch (err) {
  log(`error: ${err instanceof Error ? err.message : String(err)}`);
}
process.exit(0);
