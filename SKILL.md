---
name: client-ledger
description: |
  Self-hosted time + expense ledger for consultant projects. Use when starting
  a new client project (to bootstrap a ledger/ folder + Stop-hook auto-logger),
  when logging hours or expenses, when verifying logged hours against git
  evidence, or when generating an invoice. The ledger is JSON-backed (no DB)
  and includes a Stop hook that auto-infers sessions from git activity so
  nothing slips through the cracks.

  Triggers on: "start a client project", "set up the ledger", "track my hours
  for this client", "auto-log", "generate an invoice", "what do I owe", "what
  am I owed", "bill the client", "audit my hours", "add expenses".
metadata:
  type: skill
---

# client-ledger skill

## When to invoke

Invoke this skill whenever:

1. The user starts a new project that's for a client / has billable hours.
2. The user mentions logging time, hours, expenses, or invoicing.
3. The user asks to audit / verify hours against git activity.
4. The user wants the ledger Stop hook installed on a fresh project.

## What it does (bootstrap mode)

When the user starts a new client project, run:

```bash
# Copy the template into the project
cp -R /Users/j/code/_templates/client-ledger /path/to/project/ledger
cd /path/to/project/ledger
cp config.example.json config.json
npm install
```

Then walk the user through filling out `config.json`:

- `clientName`, `from`, `billTo`, `currency`
- `rates` per category (default + any category-specific premiums)
- `discountPercent` and `discountLabel` (e.g., 50% F&F, 0% no discount)
- `projectRoot` (relative to the ledger folder — typically `"../"`)
- `watchPaths` (folders to scan for activity — e.g., `["src", "scripts", "docs"]`)
- `phaseHints` and `commitPhaseHints` (project-specific category inference)

Then wire the Stop hook into the project's `.claude/settings.json`:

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

(Adjust the path so it resolves to the project's `ledger/` folder. If a Stop
hook already exists, ADD this entry to the array — don't overwrite.)

## What it does (ongoing use)

For ongoing client work, this skill supports:

- **Log a session**: `npx tsx ledger.ts log <hours> <category> "<note>"`
- **Log an expense**: `npx tsx ledger.ts spend <amount> <currency> <vendor> "<note>"`
- **Current owed**: `npx tsx ledger.ts total --by-phase`
- **Generate invoice**: `npx tsx ledger.ts invoice --out invoice-$(date +%F).md`
- **Audit hours vs git**: run the included `audit-history.ts` (if present) or
  inspect commits + file mod times day-by-day. Per project convention: if
  logged > evidence-span → reduce; if logged < evidence-span → leave alone.

## Style notes

- Categories are free-form strings. Common ones: `default`, `build`,
  `planning`, `refinement`, `tooling`, `docs`, `bug-fix`. Add project-specific
  ones (like `formula`, `infra`, `design`) with their own rate in `rates.json`.
- Rates use effective-from dates; new entries cascade forward. Lookup falls
  back to the `default` category if a category-specific rate is missing.
- The discount is applied to labor only — expenses are pass-through at cost.
- Auto-logger never adds to "today" (still in progress) or to dates that
  already have entries (avoids duplicates).

## Don't

- Don't ask the user to dictate hours when starting from scratch. Always
  derive from git activity + session-wrap docs + Claude transcript first.
- Don't overwrite an existing `.claude/settings.json`. Append to the hooks
  array.
- Don't auto-bump under-logged days upward. Only reduce over-logged days
  (and only on explicit audit request).
