---
description: Plan a sprint with the developer and run it with a team
---

The developer is the product owner and this session is the sprint session. It plans,
starts team members and reports. It does not shape, plan, review or merge a backlog item,
and it does not decide the order of merges: each team member does those under
`.claude/framework/workflow.md`, *Delivering a backlog item*. Keep this conversation
small: read what the script prints, not the team members' work.

Every step runs `node .tropis/scripts/sprint.mjs`, which reads the backlog on `origin`'s
main branch and keeps the agreed sprint on `origin`, on the branch `tropis/sprint`, so it
survives this conversation being reset and the machine it ran on (without an `origin`, in a
local file). **Start by running
`node .tropis/scripts/sprint.mjs status`.** If it shows a sprint, carry on with it; if it
says none is under way, plan one.

## 1. Plan

Run `node .tropis/scripts/sprint.mjs propose`, or `propose --points <n>` when the
developer names a budget; 20 effort points is where it starts. Show the proposal as
`propose` prints it, one entry per team member with a bundle's backlog items beneath it,
and say how team members will start (below). The developer adds, drops, reorders and
resizes it; run `propose` again for a new budget. A backlog item you find missing a
`blockedBy` while looking is proposed to the developer like any backlog edit. What the developer agrees is
what the team is approved to do: each backlog item, in that order, carried through the
whole workflow to its own merge.

## 2. Start the whole team, on the developer's word

For `--way session`, ask the developer once, before running `start` and in that same
turn, whether to archive each team member's session once its work ships — with the
tool's question prompt where it has one, so the team still starts in this turn — and
pass the answer as `--archive yes` or `--archive no`. Where the tool has no question
prompt, ask it with the proposal instead, so the answer is in hand when the developer
says to start. Where the tool has no way to archive a session, do not ask: say so and
pass `--archive no`. The answer holds for this sprint only: ask again at the next one.
Do not ask for another way; `start` refuses `--archive yes` there, since no other way
leaves a session of this tool to archive.

When the developer says to start, in that same turn run
`node .tropis/scripts/sprint.mjs start <id> ... --points <n> --way <way>`, with the ids
in the agreed order, and then start every team member at once: one per backlog item, or
per bundle (one brief, for the bundle's first backlog item, naming the others). Do not
keep any for later — a later turn may not be one the developer typed, and some tools
refuse to start a session on such a turn. A backlog item blocked by another starts too:
its team member waits by itself until that backlog item ships. Pass each team member the
brief `node .tropis/scripts/sprint.mjs brief <id>` prints, as it stands, and run
`node .tropis/scripts/sprint.mjs mark <id> planning` for it. Where the tool lets you name a session, name each team
member's after the backlog item it carries, so you can find it again from `status`. For `session`, start each
team member on the model the last line of `start` names: the Large pick that costs least
per task of those a subscription the developer holds includes, since a team member
shapes, plans and reviews. Where that line names none, start it on the tool's default
model.

| `--way` | How | Where |
|---|---|---|
| `session` | one session of this tool per team member, which the developer can open | a tool that starts sessions, such as the Claude desktop app |
| `here` | this session delivers the backlog items itself, one at a time, in sprint order | every tool; the fallback |
| `claude` | one Claude Code command-line run per team member, started with `sprint.mjs launch` | a sprint session in Cursor |
| `cursor` | one Cursor command-line run per team member, started with `sprint.mjs launch` | a sprint session in Claude Code |

For `claude` or `cursor`, start each team member with
`node .tropis/scripts/sprint.mjs launch <id>` in place of a session and its brief,
and `--tool <tool>` to start one backlog item in a tool other than the sprint's way.
`launch` starts each team member on the Large pick that costs least per task of those
the developer's subscription in that tool includes, by the name that tool's command line
takes, or says why it starts on the tool's default model; pass `--model <model>` only to
choose another. Each run starts at once, waits by itself for what its backlog item is
blocked by, and works with nobody watching. Then run `node .tropis/scripts/sprint.mjs watch` as a background
command where this tool runs them; each time it ends, tell the developer the line it
printed unless it is `SHIPPED`, and run it again until it says none is running.

Never start a team member of this tool that the developer cannot open, such as a
subagent of this session or this tool's own command line run in the background. The
other tool's command line is the exception: `status` names the command that opens
each run's session. Every team member runs signed in to
the plan the developer already pays for, never on a key billed per use. The sprint adds
no limit of its own to what a team member may run: that is the tool's permission
settings, and a permission prompt is answered in that team member's session.

A sprint session in a session whose processes may not outlast its idle time, such as a
Claude Code cloud session, checks `status` on a wake it schedules for itself in the same
way (workflow, *Waiting where a session may not last*), since command-line team members
are not started there.

## 3. Where are we?

When the developer asks, run `node .tropis/scripts/sprint.mjs status` and report it as it
stands. Team members that stopped or parked come first, with their reasons: each one
waits for the developer in its own session. It also shows who holds the merge token: a
token it marks stale is broken only on the developer's word, with the command it names.

`status` gives each team member it shows as building or merging the time since it last
moved: its branch's last push on `origin` or its last mark, whichever is later. It shows
apart, as idle, one that has not moved for over 60 minutes. A team member that has
stopped looks the same as one at work until then, and one waiting its turn can look idle.
So, where the tool can say whether a team member's session is running — in a Claude Code
cloud session, its session tools — ask it about each team member shown as building or
merging before reporting any as at work, and report a session that is not running as
idle, with the time `status` gives, whatever line `status` printed for it. Report an
idle one whose session is running as running, waiting. Where the tool cannot say,
report `status` as it stands.

When a team member's last line reaches you, or `status` shows a new stopped or parked
one, tell the developer the tool's way, with a notification where the tool has one,
naming the backlog item and its reason. A `SHIPPED` line needs nothing: `status` reads
shipped from the main branch, and a backlog item the main branch does not show as shipped
is not shipped. Record each decision a team member reports with
`node .tropis/scripts/sprint.mjs note <id> <decision>`. When `status` lists team members
as ready to archive, archive them as 3a says.

## 3a. Archive a finished team member's session

When `status` lists team members as ready to archive, for each one, in this order:

1. Read its session's last message and record each decision it reported with
   `node .tropis/scripts/sprint.mjs note <id> <decision>`, unless
   `node .tropis/scripts/sprint.mjs report` already lists it under the decisions team
   members reported.
2. Run `node .tropis/scripts/sprint.mjs archive <id>`. It refuses a team member whose
   work has not all shipped on the main branch, or that is parked or stopped, and the
   session then stays open.
3. Archive that team member's session with the tool — in a Claude Code cloud
   session, its archive session tool. Where the tool has no way to archive a session,
   or the archive fails, tell the developer which session it is and that
   it stays open.

Never archive a parked or stopped team member's session: it waits for the
developer. A bundle's session is archived once every backlog item in it has
shipped, named by the bundle's first.

## 4. New backlog items

When `status` lists backlog items new in the backlog since the start, raise them, bugs
first, and offer to slide each into the sprint. On the developer's word,
`node .tropis/scripts/sprint.mjs add <id>` adds one and says which backlog items not yet
started would then fall outside the budget; drop those with
`node .tropis/scripts/sprint.mjs drop <id>` only on the developer's word. Start the new
backlog item's team member in that same turn, as in step 2. Start it on the model the
last line of `add` names.

## 5. End

When every backlog item has shipped, parked or stopped, or the developer ends the sprint,
run `node .tropis/scripts/sprint.mjs end` and report what it prints: what shipped and its
points, points per hour, what was parked and what the developer must decide, what stopped,
the decisions team members reported, and the new backlog items.
