# client-ledger

Self-hosted time + expense ledger for solo consultants. JSON-backed (no DB),
pure TypeScript, AGPL-3.0-licensed. Includes a Claude Code Stop-hook
auto-logger that infers sessions from git activity so you never miss a
billable hour.

## What it does

- **Track time** in per-category sessions (`default`, `build`, `bug-fix`, etc.)
- **Track expenses** with EUR/USD support and per-date FX
- **Apply a discount** (Friends & Family, retainer, prepay, etc.) to labor only
- **Generate Markdown invoices** with continental or US monetary formatting
- **Auto-log** sessions when a Claude Code conversation ends — no manual entry

## Quick start

```bash
# 1. Drop this folder into your project as `ledger/`
cp -R client-ledger your-project/ledger

# 2. Configure (copy example then edit)
cd your-project/ledger
cp config.example.json config.json
$EDITOR config.json    # set your name, client, rates, discount %, etc.

# 3. Install + run
npm install
npx tsx ledger.ts rate 100 EUR --from 2026-01-01
npx tsx ledger.ts log 2 build "spec + skeleton"
npx tsx ledger.ts total
npx tsx ledger.ts invoice --out invoice-$(date +%F).md
```

## CLI cheat sheet

```bash
# rates (one per effective date per category)
npx tsx ledger.ts rate 100 EUR --from 2026-01-01
npx tsx ledger.ts rate  80 EUR --from 2026-01-01 --category docs

# discount (single optional discount on labor only)
npx tsx ledger.ts discount 25 "Retainer"     # 25% off labor
rm discount.json                              # remove it

# FX (manual entries; one rate per date)
npx tsx ledger.ts fx EUR_USD 1.08 --date 2026-01-01

# sessions
npx tsx ledger.ts log 2.5 build "spec page"
npx tsx ledger.ts log 1   bug-fix --date 2026-01-04

# expenses (reimbursable by default)
npx tsx ledger.ts spend 19.99 USD "Some SaaS" "monthly"
npx tsx ledger.ts spend 9 EUR Coffee --no-reimburse

# totals
npx tsx ledger.ts total
npx tsx ledger.ts total --usd
npx tsx ledger.ts total --by-phase --from 2026-01-01 --to 2026-01-31

# list any table
npx tsx ledger.ts list sessions
npx tsx ledger.ts list expenses
npx tsx ledger.ts list rates
npx tsx ledger.ts list fx

# invoice (Markdown out)
npx tsx ledger.ts invoice
npx tsx ledger.ts invoice --usd --out invoice-2026-01.md
```

## Auto-logger (Claude Code Stop hook)

`auto-log.ts` runs every time a Claude Code session in your project ends. It:

1. Finds the latest session date in `sessions.json`.
2. For each calendar date between (latest + 1) and yesterday:
   - Skips dates that already have an entry (idempotent).
   - Looks at git commits + file mod times in your configured watch paths.
   - If there's activity: estimates hours (span between first and last edit,
     0.25h–9h, rounded to 0.25h), infers the category from path patterns
     (`config.json → phaseHints`), and appends a session.
3. Never touches today (work still in progress).
4. Always exits 0. Logs every decision to `.auto-log.log` for transparency.

### Wire to Claude Code

In your project's `.claude/settings.json`:

```json
{
  "hooks": {
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "cd \"$(dirname \"$CLAUDE_PROJECT_DIR\")/ledger\" && npx --no-install tsx auto-log.ts >/dev/null 2>&1 || true"
          }
        ]
      }
    ]
  }
}
```

(Adjust the path to your `ledger/` folder; the example assumes
`<project>/<code-root>/.claude/settings.json` with `ledger/` as a sibling of
the code root.)

### Configuring the heuristic

Edit `config.json`:

```json
{
  "projectRoot": "../",
  "watchPaths": ["src", "scripts", "docs"],
  "phaseHints": {
    "docs":    ["/docs/", ".md", ".pdf"],
    "tooling": ["/scripts/"],
    "bug-fix": []
  },
  "commitPhaseHints": {
    "bug-fix": ["fix(", "fix:", "bug(", "hotfix"],
    "docs":    ["docs(", "docs:"],
    "tooling": ["chore(", "chore:"]
  }
}
```

`phaseHints` looks at file paths; `commitPhaseHints` looks at commit message
prefixes. The phase with the highest score wins.

## File layout

```
ledger/
├── auto-log.ts       # Stop-hook auto-logger
├── config.json       # your settings (gitignore'd if it has secrets)
├── config.example.json
├── discount.json     # optional — single discount applied to labor
├── expenses.json
├── fx.json           # EUR↔USD rates by date
├── ledger.ts         # CLI entrypoint
├── package.json
├── rates.json        # per-category rate history
├── sessions.json
├── src/              # implementation
└── tests/            # vitest suite
```

## Why not a database?

Plain JSON is human-editable, diff-friendly, and version-controllable. Schemas
are validated on every read (via zod), so bad data fails loudly. The whole
folder is your data — back it up by committing to git.

## License

GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later).
Copyright © 2026 Justin Bell.

See [LICENSE](./LICENSE) for the full text and [NOTICE](./NOTICE) for the
copyright notice. AGPL means: free to use, fork, and modify — but if you
host it as a network service or bundle it into a product you distribute,
your modifications must also be made available under AGPL.
