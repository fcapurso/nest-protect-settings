#!/usr/bin/env bash
# Shared machinery: no part of this file is project-owned.
# capture-at-merge.sh — PreToolUse hook for Bash.
#
# Fires when a plan is being merged. Surfaces the routing questions that the
# review record's "Learnings routed" section owes, and points at the
# documentation closeout table. The `if` in settings.json is an optimisation;
# this script still checks the command itself and exits silently otherwise.

set -u

payload=$(cat)
. "$(dirname "${BASH_SOURCE[0]}")/hook-reply.sh"
reply_on_exit

# The reply goes through hook-reply.sh, measured to reach Claude Code and not
# refused by Cursor — see .claude/rules/harness-scripts.md. No tool gate: the
# same reply is sent whichever tool runs this.

command=$(printf '%s' "$payload" | python3 -c "
import sys, json
try:
    data = json.load(sys.stdin)
    print(data.get('tool_input', {}).get('command', '') or '')
except Exception:
    print('')
" 2>/dev/null || echo "")

# Match a plan merge at command position (command-at-position.py). Do not rely
# on settings.json `if` alone.
printf '%s' "$command" | python3 "$(dirname "${BASH_SOURCE[0]}")/command-at-position.py" 'gh pr merge' || exit 0

cat <<'EOF'
Merging a plan — what did it teach, and what did it build?

- What did this teach that is true beyond this plan?
- What did it build — a command, a guard, a script — that a set-up project would want? That owes an upstream queue entry, exactly as a lesson does.
- Where was it written: a rule, a decision record, the blueprint upstream, a backlog item?
- If nothing generalises, say so in the review record's Learnings routed section rather than leaving it blank.
- The doc-closeout table applies now too — see .claude/framework/workflow.md.
- The Review record is owed BEFORE this merge, on the plan file. If you are
  self-merging, you are the merging party and it is yours to write — there is no
  separate reviewer coming. A plan whose handover is on main and has no record
  turns the suite red, and not on your branch: on the next one to rebase.
EOF

script_dir=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# Installed at .tropis/hooks/, two levels below the project root.
project_root=$(CDPATH= cd -- "$script_dir/../.." && pwd)
# Prefer git toplevel when available
if toplevel=$(git rev-parse --show-toplevel 2>/dev/null); then
  project_root="$toplevel"
fi
branch=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "")
plans_dir="$project_root/docs/superpowers/plans"

if [ -d "$plans_dir" ] && [[ "$branch" == plan/* ]]; then
  # Installed, plan-binding.js is in .tropis/scripts/, beside this hook's .tropis/hooks/;
  # in the framework's source both are in scripts/.
  binding="$script_dir/../scripts/plan-binding.js"
  [ -f "$binding" ] || binding="$script_dir/plan-binding.js"
  # A quoted heredoc reaches node byte for byte. The program used to sit in single
  # quotes with every backslash doubled, which made it a syntax error that 2>/dev/null
  # hid, so no Delivers list was ever printed.
  node --input-type=module - "$branch" "$plans_dir" "$binding" <<'JS' 2>/dev/null || true
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const [branch, plansDir, binding] = process.argv.slice(2);
try {
  // The reader the plan check uses, so the two cannot disagree about a plan.
  const { extractSection, deliversIds } = await import(pathToFileURL(binding).href);
  // The branch plan/<slug> carries docs/superpowers/plans/<yyyy-mm-dd>-<slug>.md.
  const suffix = branch.replace(/^plan\//, "");
  const files = readdirSync(plansDir).filter((f) => f.slice(11) === suffix + ".md");
  if (files.length !== 1) {
    throw new Error(files.length === 0
      ? "no plan is named after the branch"
      : "more than one plan is named after the branch");
  }
  const markdown = readFileSync(join(plansDir, files[0]), "utf8");
  const missing = extractSection(markdown.replace(/<!--[\s\S]*?-->/g, ""), "Delivers") == null;
  const ids = deliversIds(markdown, files[0]);
  process.stdout.write("\nDelivers (promote before merge):\n");
  if (missing) process.stdout.write("- (missing ## Delivers heading)\n");
  else if (ids.length === 0) process.stdout.write("- None.\n");
  else for (const id of ids) process.stdout.write("- " + id + " — is it shipped?\n");
} catch (e) {
  process.stdout.write("\nDelivers: could not read the plan for " + branch + " (" + e.message + ")\n");
}
JS
fi

exit 0
