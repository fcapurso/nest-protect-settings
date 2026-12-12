# Development workflow
<!-- layer: framework -->

The spine of a change. Scale the ceremony to the change: a two-line fix does not need a
design document; a new subsystem does. **State which steps you are skipping and why** —
silent skips are what let quality drift, and they are the only thing this document
genuinely forbids.

## Who does what

Specification and execution are done by **different sessions.**

The session that shapes a change and writes its plan acts as business analyst and
technical lead. It writes the plans and does **not** execute them. Execution is
dispatched to separate agents, which may dispatch their own review subagents.

**The one exception is a change whose result can be stated only by producing it.** Its
author may build it and send it to a fresh agent to review, instead of describing it
for an executor, and decides which when writing the plan — never both:
`.claude/rules/planning.md`, *Do not rehearse the work to write its plan*.

A plan must therefore be **self-contained** — every piece of evidence and reasoning its
executor needs is in the plan. If an executor has to ask the specifying session what
something means, the plan was underwritten.

The specifying session decides two things per plan, independently:

- **Model tier** — how much judgment does *executing* it require? A plan that specifies
  its target content verbatim can run on a small model however much thought went into
  writing it. Do not pay twice for reasoning already spent.
- **Merge authority** — **self-merge** when the merge criteria are mechanically
  checkable; **parent review** when correctness depends on context the specifying session
  holds, or when the change is hard to reverse.

It hands each plan over with the **thin prompt `/dispatch` prints** — see
`framework/dispatch.md`.
Prompts state capability, never vendor.

### The handovers, and who owes what at each

A change passes through more hands than "specify, execute, review". Naming them matters,
because for a long time three of these had no stated obligations and things fell through
them.

| # | Handover | The one handing over owes |
|---|---|---|
| 1 | **Specifying session → executing agent** | A self-contained plan, and the thin prompt `/dispatch` prints for it |
| 2 | **Executing agent → reviewing session** | A pull request and a handover report on the branch |
| 3 | **Reviewing session → developer** | A statement of what to look at, once the branch is deployable — drafted with `/manual-check`, which writes the numbered steps to `docs/verification-log.md` as `pending` before the developer runs them |
| 4 | **Developer → reviewing session** | What they found by using it — recorded on that same entry as `pass`, or `fail` naming the step and what was seen instead |
| 5 | **Reviewing session → `main`** | A review record, then the squash-merge |

**3 and 4 are required for anything with a screen.** A reviewer can re-run every check and
still miss what one minute of clicking finds — a deploy that shipped an interface with no
script, a read path that had never worked, a control that opened the wrong thing. None of
those was visible to a green suite. For changes with no user-visible surface, say so in the
review record and skip them.

**A manual check asks only what a person alone can judge: how a screen looks and
reads.** The developer does it signed in as themselves and at most one other plain
account, with a screenshot for each step. Every other step — signing in as other
accounts, reading platform logs or accessible names, waiting for emails or timers,
checking that nothing else changed — is an end-to-end test on the deployed build,
written by the plan's executor, and a plan may not hand it to the developer. A unit or
render test does not stand in for it: in one project a pull request's accessible names
were empty on the rendered page while its render tests passed. Found where one sprint's
morning came to about 25 such steps over four pull requests, which the developer could
not sustain.

**The developer is not a second reviewer.** They use the thing. Findings come back as
symptoms — "this looks wrong", "my triggers are gone" — and diagnosing them is the
reviewing session's job, not theirs.

### When review finds a defect

The reviewing session may fix it, or send it back out. The test is: **could I be wrong
about what the fix should be?**

- **No — it is understood and mechanical.** Fix it on the branch. Every agent is a fresh
  session, so sending back means paying for a whole dispatch to change twenty lines.
  **Say so plainly in the review record**, and let the developer's testing be the check.
- **Yes — it needs judgment, changes behaviour, or reopens a design question.** Write the
  instruction and dispatch it. It then gets its own handover report and a real review.

**A reviewer who fixes and merges has approved their own code.** That is the arrangement
this workflow rejects everywhere else, and it is tolerable only because the fix is small,
declared, and lands in someone else's hands before merge. When those three do not all
hold, dispatch it instead.

**Asking the developer does not convert a judgment call into a mechanical one.** A
reviewer who finds a design defect, puts it to the developer, gets a decision, and then
implements it has satisfied the test above and still ended up approving their own work.
The developer deciding *what* should change is not authority for the *reviewer* to be the
one changing it — that is a second, separate question, and the answer is usually no.

**The signal is the kind of defect, not its size.** A review that is turning up code
defects is a review. A review that starts turning up *design* defects — a wrong storage
choice, a wrong UI technology, a feature that means something other than intended — has
stopped being a review, however willing the reviewer is and however clear the fix looks.
Stop and dispatch a plan.

**Design feedback on a backlog item that has passed its criteria is a new backlog item.**
The plan dispatched above is the plan of a new backlog item, never a revision of the
running item's plan. Once every acceptance criterion of the item under review is met —
its checks green and each manual check recorded as `pass` — the item ships on those
criteria. A change of design raised after that, by the review or by the developer using
it (another title, another layout, a field that should behave otherwise), is captured
with `/idea`, shaped and planned on its own, and the running item merges unchanged. An
item that grows after its criteria passed has no criteria for what it grew, and its plan,
its review record and its squash commit then describe something other than what landed.
**A developer's answer to a design question is not permission to extend the running
item.** It decides what the new backlog item will do. Only feedback showing that a
criterion was not in fact met belongs to the running item: that is a defect, handled as
above, and the item does not ship until it is fixed.

> This is written from a review that did the opposite: it converted a panel from one UI
> technology to another, removed a storage layer, and changed what the feature meant —
> each put to the developer and approved, each then implemented and reviewed by the same
> session. It shipped and worked, because the developer exercised it by hand across
> several deploys. That is the mitigation, not the process.

### How many plans

A plan lands as one commit with one message, so **a plan must be one thing that becomes
true.** State what becomes true in one sentence: if you need the words *"and also"*, it
is two plans. Decide this while writing, not at merge — a squash cannot be split.

Mixing application and framework changes is fine when it passes that test, which it does
when the framework half exists to serve the application half. Full rule:
`.claude/rules/planning.md`.

## Branching

- One branch per plan: `plan/<id>-<slug>`. Do not commit feature work directly to `main`.
- **A session creates its branch in a worktree of its own, never in the main
  checkout.** Two sessions open on one project share the main checkout, so one
  session's checkout or pull moves the branch the other is working on: a commit lands
  on the wrong branch, or starts from the other session's work, and nothing says so
  until a push carries it. So a session about to create a branch — a plan's executor,
  the session landing a backlog edit or a plan, the one dispatching — runs
  `git fetch origin && git worktree add ../<repo>-<slug> -b <branch> origin/main` and
  works there. The base is `origin/main` whatever the main checkout has checked out.
  The main checkout stays on `main`, used only to pull and read. A hook refuses
  `git checkout -b`, `git switch -c` and `git branch <name>` in the main checkout and
  prints that command. Once the branch has merged, remove the worktree and delete the
  branch, as *Merge and clean up* does.
- **A cloud session leaves the branch it was assigned alone.** A Claude Code cloud
  session starts in its only checkout, on a branch the cloud assigned it. It does a
  plan's work as any session does: it creates the plan's branch in a worktree from
  `origin/main` (above) and pushes that branch, one worktree per plan. It commits
  nothing to the assigned branch and needs nothing merged from it.
- **Where the main branch is gated, nothing goes directly to `main`.** It is gated when
  its host refuses a merge whose checks have not passed — on GitHub, the ruleset Tropis
  ships — and an agent treats it as gated unless `.tropis/project.json` records
  `"ungated"`. There every change reaches `main` through a pull request: paperwork
  through the queue below, and anything else through a pull request of its own that
  merges itself once green: commit on a branch in a worktree of its own (above), take
  the merge token, push it, open the pull request, run
  `gh pr merge <N> --auto --squash` with `--subject` and `--body` (or, where `gh pr`
  is refused, as *Merge and clean up* says), and then run
  `node .tropis/scripts/main-status.mjs --pull-request <N>`.
  Release the token once that command has reported (*The merge token*).
  **Setting auto-merge does not finish the job; the change is done when that command
  reports the main branch green.** Auto-merge does not update a branch, and the host
  requires one up to date with `main`, so a pull request that falls behind sits
  unmerged with nobody told. The command brings it up to date and keeps waiting, and
  stops, naming the pull request, when it conflicts, a check fails, auto-merge is
  off, or a pull request set to merge by rebase falls behind. Dispatch's move of a
  backlog item to `building` is paperwork: the dispatching session lands it through the
  queue and waits until it has merged before the executor starts. Before that pull
  request opens, the overlap check runs on the plan (*Plans that touch the same files*).
- **Paperwork waits in one queue and lands about once a day.** On a gated main branch
  each pull request starts the pipeline when it opens, again when it merges, and on the
  push to `main`. So paperwork — a backlog edit, a board refresh, a plan file, a claim,
  a verification record, any prose step — does not land through a pull request of its
  own. Every session, a sprint's team member included, adds it to one queue on
  `origin`, the branch `tropis/paperwork`, and the queue lands through one pull request
  that merges by rebase, so the main branch still keeps one commit per step.
  - **Prose is what the pipeline says it is.** A step is paperwork when
    `node .tropis/scripts/pipeline.mjs plan --base <step>^ --head <step>` prints
    `framework=run` and `skipped` for every other stage. Nothing else decides it, and
    `paperwork.mjs add` asks it of every step. A change under `.claude/`, `.tropis/` or
    the project's tooling that the pipeline counts as framework is paperwork too, and a
    step touching rules, rule additions, framework documents or commands still owes its
    fresh-agent check, written in that step's own commit body.
  - **Make each step in a worktree of your own**, on a branch
    `paperwork/<yyyy-mm-dd>-<slug>` in `../<repo>-paperwork-<slug>`, from `origin/main`
    like any branch. One commit per step, its message saying what the step makes true,
    as a squash message would: it is the commit the main branch will keep. The branch
    itself is never pushed.
  - **Add each step as soon as it is committed:** `node .tropis/scripts/paperwork.mjs
    add`. It puts on the queue every commit of the branch that the queue and the main
    branch do not already hold, and pushes it. A step not yet added is on this machine
    only, so a turn does not end with one.
  - **A step that is not prose leaves the worktree.** `add` refuses it and pushes
    nothing. Cherry-pick that commit onto a branch of its own from `origin/main`, in a
    worktree of its own, then `git reset --hard HEAD~1` in the paperwork worktree, and
    land the step as a plan or a change of its own. Never `git stash`: the stash is
    shared by every worktree of the repository, so another session can take it.
  - **A step that conflicts with the queue is made again on it.** `add` names the
    files and pushes nothing. Start a worktree from `origin/tropis/paperwork`, make the
    step again there, and add it from there.
  - **The queue lands when work waits on it, or once a day.** Land it at once, without
    asking, before anything that needs a queued step on the main branch: a dispatch,
    whose executor starts from `origin/main`; a claim; adding a backlog item to a
    running sprint; a release; a step another session has to read there. Land it too
    when `add`, `paperwork.mjs status` or `/next` says it is due, its oldest step a day
    old, and when the developer says to. Otherwise leave it: what waits lands with the
    next.
  - **Landing is a merge like any other.** Take the merge token (*The merge token*),
    then run `node .tropis/scripts/paperwork.mjs land`. It rebases the queue on
    `origin/main`, pushes it, opens its pull request or finds the one already open, and
    sets it to merge itself by rebase, refusing a pull request that is not prose. Wait
    with `main-status.mjs --pull-request <N>`; when that stops because the branch is
    behind, run `land` again and wait again. Release the token once the wait has
    reported.
  - **When the queue conflicts with the main branch, `land` names the files** and
    pushes nothing. Start a worktree from `origin/tropis/paperwork` on a branch of its
    own, run `git rebase origin/main`, and resolve: in the files every plan touches by
    keeping both sides' additions and rebuilding the board (*Plans that touch the same
    files*); in any other file, have the resolution reviewed. Push it back with
    `git push --force-with-lease=tropis/paperwork:<the commit you started from> origin
    HEAD:tropis/paperwork`, and run `land` again.
  - **A claim enters the queue only under the merge token, and lands at once.** Take
    the token, bring the paperwork worktree up to date with
    `git fetch origin && git rebase origin/main`, run the overlap check (*Plans that
    touch the same files*), commit the claim, add it, and land the queue, so every
    earlier claim is on `main` and in the worktree when the check runs.
  - **After it lands, check that it landed as steps.** Note `origin/main` before the
    merge. Afterwards `git log --merges <before>..origin/main` prints nothing, and each
    step's subject appears once in `git log --format=%s <before>..origin/main`. Commits
    other pull requests landed meanwhile appear there too and are not a fault. Once
    every step of a paperwork worktree has landed, remove the worktree and delete its
    branch, as *Merge and clean up* does.
- **Where it is not gated, what may go directly to `main` is what cannot change how an
  agent behaves**: the
  backlog, generated documentation, plan and spec files, the release notes and version
  `/release` commits, the README `/refresh-readme` commits, and prose under `docs/`.
  **Anything under `.claude/rules/`, `.claude/rule-additions/` or `.claude/framework/`
  needs a branch, and so does anything under `.claude/commands/`**: a command changes
  how every later session behaves. A command edit needs a commit body but no fresh-agent
  check, unless it changes what an agent is told to do.
- **Where CI skips some paths, that filter and the list above are one list.** What may
  skip a pull request should be exactly what CI may skip. Encode it once, in the CI
  configuration, and have each place point at the other rather than restate it — two
  copies of one claim drift. A generated or guarded file inside an excluded directory
  must be re-included, or its guard fails later on an unrelated branch: a document a test
  checks is not prose. **Prove an exclusion on a pull request whose entire diff is the
  excluded file**, based on the branch carrying the filter. A pull request path filter
  is evaluated against the whole pull request diff, not the latest push, so once a
  checked file is in the diff every later commit matches: in one project a prose-only
  commit on a pull request already carrying the workflow started a run in seven seconds,
  and the same change as its own pull request started none in 201.
- **Say whether anything enforces this.** Tropis's pipeline asks the host on every run,
  and the `host` step that ends its plan job fails the run until the main branch requires a pull request and a passing
  check and auto-merge is not turned off, or `.tropis/project.json` records `"ungated"` with the
  reason, which every run then repeats in its summary. Where the project records a
  reason, also write in its own `AGENTS.md` that nothing refuses a push to `main` or a
  red merge, with the date it was checked: a reader who assumes a gate exists will trust
  a green tick that nothing was checking. The moment to repeat it is the commit itself:
  `framework-commit-check.sh` speaks at any commit on `main` where no reason is
  recorded, and otherwise only when the commit carries something that belonged on a
  branch.
- **A promote pipeline never writes to the main branch.** Where the project includes
  the optional release section, the version and the promoted notes reach `main` through
  `/release`'s own pull request, and the promote pipeline only tags a commit `main`
  already holds, so a gated project needs no bypass to release. A project whose own
  release pipeline still pushes to `main` records why it is ungated until it follows
  that section.
- **A commit touching `.claude/rules/`, `.claude/rule-additions/` or
  `.claude/framework/` states what its fresh-agent check found, in the body.** One or
  two sentences: what the agent was asked to do, whether it found what the change
  intended it to find, and **which tool and version ran it, on which operating system
  and architecture — never the computer's name**. A check whose result lives only in
  the session that ran it is a check nobody after you can see, and one that does not
  name its tool cannot be told apart from a check of something else.

  Not a PR, not a plan — a branch and two sentences. The cost is minutes and the thing it
  buys is a moment where the change is separable from `main` while somebody looks at it.

  **This path still owes the doc closeout a plan would have owed**, in particular
  whether the change taught or built something portable. A *no durable change* answer
  goes in the commit body here, as it goes in the review record's *Learnings routed* on
  a plan.

  **This carve-out used to cover "documentation, backlog, and workflow changes", and that
  is the path most framework changes took.** In the installation where this was measured,
  more than half the commits touching the instruction layer landed on `main` with no
  branch and no recorded check — among them the handover requirement itself, every fix for
  rules delivered where nothing loads them, and a rule that was false about the code for
  two days while being delivered into every session in that area.
  These are the highest-leverage files in the repository: an error
  in one is executed silently by every later session until something external catches it.
  They were receiving the least process, and FW-004 names why that is structural rather
  than careless — the framework is the only part of the system authored and reviewed in
  the same context.

  **The fresh-agent check is the reviewer this arrangement otherwise has no way to get**,
  which is why its outcome goes in the commit body rather than staying in the session that
  ran it. Where it ran, it worked; there was previously no way to tell from the repository
  whether it had run at all.
- **A dispatched agent always works in its own worktree**, never in the directory the
  specifying session is using:
  `git worktree add ../<repo>-<id> -b plan/<id>-<slug> origin/main`
  This is not only for concurrency. A shared working directory means a `git checkout` by
  either party silently redirects the other's commits onto the wrong branch.
  The `../` is load-bearing: a worktree nested inside the repository that gets its own
  install breaks tools that resolve upward. `rules/planning.md`, *A plan names the
  checkouts it may touch*, says why and what to do where a tool chooses the location.

## Preflight — before creating a branch

```bash
git fetch origin
git status --porcelain          # must print nothing
git rev-parse main origin/main  # the two hashes must be identical
```

**If `main` is ahead of `origin/main`, stop.** A pull request diff is computed against
`origin/main`, so every unpushed commit on local `main` is swept into the squash-merge —
landing unrelated work under a message that describes none of it, and destroying the
granular history in the process.

If the tree is dirty, stop and report rather than stashing or committing it.

Push `main` before dispatching, or hand the agent an explicitly stated base commit.
Where `main` is gated nothing is committed on it to push: the dispatch's status change
lands through its own pull request first.

## Scope check — before merging

```bash
git diff --stat origin/main...HEAD
```

Every file must appear in the plan's file list. Anything else means the base was wrong.
**This is the cheapest check in the workflow and it catches the most expensive mistake** —
one glance at a file count is enough.

## Plans that touch the same files

Two backlog items can be built at the same time. Each plan lists every file it touches, so
whether two of them overlap is judged from their plans, never guessed from the backlog
items.

- **At claim, before the move to `building` lands**, run
  `node .tropis/scripts/plan-overlap.mjs --claim <plan>`. It compares the plan's File
  Structure table with the plan of every backlog item already in `building` and, where
  they share a file, names the backlog item and the files and writes `**Merges after:**
  <id>` into the plan's header. It leaves out, and says so, a backlog item ordered after
  the plan's own through `after` or `blockedBy`, directly or through others: that one
  merges after this plan, never this plan after it. Land the claim with that line.
  Build either way: whoever claimed second waits at merge. Claims land one at a time, so
  every earlier claim is already on `main` when the check runs.
- **It compares files, not lines.** Two plans touching one file in unrelated places
  still wait for each other; the one rebase settles it. It ignores the files every plan
  touches — the backlog, the bands file, the generated board, the release notes and the
  decision record — or every pair of plans would overlap. A conflict in one of those on
  rebase is resolved mechanically, keeping both sides' additions and rebuilding the
  board, and needs no review. A conflict in any other file needs its resolution reviewed.
- **A session may add to `Merges after`, never remove from it**, also when it finds a
  dependency while planning. Needing the other backlog item's code is not this: that is
  `blockedBy`, and no branch is built on another unmerged branch.
- **Before merging**, run `node .tropis/scripts/plan-overlap.mjs --wait <plan>` as a
  background command that wakes you when it ends (where a session may not last, with
  `--once`: *Waiting where a session may not last*). It asks `origin` every 30 seconds
  until no backlog item the plan merges after is `building` there — shipped, dropped, or
  parked back to `shaped` — and goes ahead at once when the plan has no `Merges after`. It
  has no time limit: a backlog item still building after hours is still being worked on,
  and its session ends the wait by landing or parking it. `--timeout <minutes>` sets a
  limit, after which it exits 3 and prints `STOPPED: waiting on <id>`: report that line
  and stop.

## The merge token

A gated main branch that requires branches to be up to date lets one pull request
merge at a time, and each merge puts every other open pull request behind, to update
and run its checks again. So sessions working at the same time take turns, under one
token on `origin` that any session can take: the branch `tropis/merge-token`, whose
last commit names its holder and when it was taken. The token is free when no such
branch exists or when its last commit says `holder: none`; the branch is never deleted.
It is taken and released by git pushes alone, so it works where `gh` cannot write.

- **A pull request about to merge holds the token** — a plan's, a claim's, a backlog
  edit's, a release's — whoever opens it: a session started by hand as much as one a
  sprint started. Once the plan's wait has gone ahead (*Plans that touch the same
  files*), run `node .tropis/scripts/merge-token.mjs take`. It takes the token in the
  current branch's name, or waits, asking every 30 seconds, while someone else holds
  it. Then rebase once on `origin/main`, re-run the merge criteria, push, open the pull
  request, set it to merge itself, and run `main-status.mjs --pull-request <N>`
  (*Merge and clean up*).
- **A pull request opened before its work is ready is a draft, and takes the token when
  it is marked ready.** Open it as a draft (`gh pr create --draft`, or `-F draft=true`
  to `gh api -X POST 'repos/{owner}/{repo}/pulls'` where `gh pr` is refused). The
  pipeline starts no job on a draft, so the pushes made while it is worked on cost
  nothing, and it holds no token, so other sessions merge meanwhile. To have one run
  while still working, mark it ready and, once the run has started (`gh run list
  --branch <branch> --limit 1` shows it), convert it back to a draft (`gh pr ready <N>`
  and `gh pr ready <N> --undo`, or where `gh pr` is refused, the session's own route,
  such as its GitHub tool's ready-for-review and convert-to-draft operations): converting
  starts nothing, and the run goes on. That mark takes no token, since nothing merges
  while auto-merge is not set. To prove a
  test on its own environment, do that once, so the run creates the environment, then
  run the one-test workflow as often as needed. When it is ready: take the token, rebase
  once on `origin/main`, re-run the merge criteria, commit what belongs in the merge (a
  backlog item's move to `shipped`, a review record), push with `--force-with-lease`,
  mark it ready, set it to merge itself, and run `main-status.mjs --pull-request <N>`.
  The run that marking it ready starts is the one that merges it, and it skips the
  stages that already passed on that code, as a push's run does.
- **Release it once that command has reported**, green or red: `node
  .tropis/scripts/merge-token.mjs release`. Keep it instead for a follow-up pull request
  straight after, where one is needed, and release it after the last one. A backlog
  item's move to `shipped` is not one: it is committed on the plan's branch before the
  pull request is set to merge, and lands in the squash (*Delivering a backlog item*).
  Without `--holder`, a release acts for the branch you are on, so from any other
  branch, `main` after a merge included, name the branch it was taken in: `release
  --holder <branch>`. A release frees the token only for its holder, by pushing a commit
  that says `holder: none`; otherwise it says who holds it and leaves it.
- **Hand it back before a fix that needs judgement.** When the merge criteria fail
  after the rebase in a way that is not mechanical, release the token first, then fix.
  A clean rebase needs no new review; a conflict needs its resolution reviewed, except
  in the files every plan touches (*Plans that touch the same files*).
- **The wait ends when something happens, not after a time.** Run `take` as a
  background command that wakes you when it ends (where a session may not last, with
  `--once`: *Waiting where a session may not last*). It waits as long as the holder is
  working, however long that is, and takes the token once it is free. When the token
  turns stale (below), it exits 3 and prints `STOPPED: waiting for the token, held by
  <holder>, which is stale`, the reason and the command that breaks it: report that line
  and stop, because breaking a token is the developer's call. A hold never turns stale,
  so a session waits for the developer to release it. `--timeout <minutes>` sets a
  limit, after which `take` exits 3 and prints `STOPPED: waiting for the token, held by
  <holder>`.
- **The token goes to whoever has waited longest.** A `take` that finds the token
  held, or free but owed to an earlier waiter, writes its holder's name at the end of
  a line of waiters kept in the token's own commit, and keeps its place each time it
  asks again. A free token goes only to the first name in that line, so a session
  that asks every 30 minutes, as one that may not last must, gets it in its turn
  rather than after every session asking every 30 seconds. There, `take --once`
  exits 5 with `Still waiting: the merge token is free and goes first to <name>`. A
  name that has not asked for 45 minutes leaves the line. A hold takes no place in
  it and takes a free token at once. The cost: when the first in line asks only
  every 30 minutes, a released token can sit free for up to that long.
- **A hold is the developer's.** `node .tropis/scripts/merge-token.mjs take --hold`
  takes the token in their own name, git's `user.name`, for example while a release
  runs, and `release --hold` gives it back. An agent runs these only on the
  developer's word, as `/release` does. Every other session waits meanwhile.
- **A stale token is broken only on the developer's word.** `/next` says who holds the
  token and for how long. A token held by a branch with no open pull request and no
  push for 30 minutes is shown as stale, with the command that breaks it,
  `node .tropis/scripts/merge-token.mjs break --holder <holder>`. Where `origin` is on
  GitHub, a token whose holder's pull request has merged is not stale while the main
  branch's run on the merge commit has not finished: the holder is waiting for that
  run, as *Merge and clean up* says. Once the run has finished, or where the runs cannot
  be read, the 30 minutes apply as before. A hold is never stale.
  Where `origin` is not on GitHub, pull requests cannot be asked, so a token held by a
  branch for 30 minutes is stale when that branch is absent on `origin` or has had no
  push for 30 minutes.
- **Nothing about the main branch's safety depends on it.** A session that ignores the
  token, a project on an older release, or a person merging on GitHub still cannot put
  a red or out-of-date change on a gated main branch; the cost is the extra update and
  re-run the token avoids. No check refuses a pull request opened without it. Where
  `take` cannot reach the token at all, it exits 2 saying why: report the line, and go
  on without it.

## Waiting where a session may not last

Three waits end when something happens: for what a backlog item is blocked by
(`sprint.mjs wait <id>`), for the plans a plan merges after (`plan-overlap.mjs --wait
<plan>`), and for the merge token (`merge-token.mjs take`). Run as one long background
command, each depends on the session's processes outliving its idle time.

Where they may not — a Claude Code cloud session, whose container can be replaced while
it sits idle, ending every process in it, and whose background commands stop after two
hours — run each wait with `--once` instead. It checks one time and exits. Exit 5 and a
line starting `Still waiting:` mean the event has not happened; every other exit means
what it means without `--once`. On exit 5, schedule a wake for 30 minutes later with the
session's own scheduling tool whose schedule survives a restart (`send_later` in a
Claude Code cloud session), naming the command to run again, and end the turn. On that
wake, run the command again. A scheduler that lives in the container, such as cron, does
not survive a replacement.

**The wake names where and for whom.** A wake may start in the session's only checkout,
on the branch the cloud assigned it, and after a replacement the plan's worktree may be
gone. So the command a wake runs is written whole: it changes to the plan's worktree and
passes the holder, as in `cd ../<repo>-<slug> && node .tropis/scripts/merge-token.mjs
take --once --holder <the plan's branch>`. A wake that finds the worktree gone first
re-creates it from the pushed branch, `git fetch origin && git worktree add
../<repo>-<slug> <the plan's branch>`, and runs the command there. Without `--holder`,
`take` names the holder from the branch it runs on, so a wake in the main checkout would
take the token for the assigned branch, and the plan's release would then not match it.

A wait for a pull request is a subscription to its activity instead, where the tool has
one (*Merge and clean up*). Each check is a turn, so a long wait costs about two turns an
hour; the wake is how a wait ends without anyone watching.

## Merge and clean up — in this order

The order matters. `gh pr merge --delete-branch` deletes the local branch first, and if
that fails it abandons the remote deletion too — leaving an orphaned branch on the
server. A worktree still holding the branch is exactly what makes it fail.

```bash
git worktree remove --force ../<repo>-<id>   # release the branch first
git branch -D plan/<id>-<slug>
gh pr merge <N> --squash --delete-branch \
  --subject "<type>(<scope>): <net functional gain>" \
  --body "<intent — what is now true that was not before>"
git checkout main && git pull origin main
node .tropis/scripts/main-status.mjs --wait HEAD   # the run this merge started
```

`--force` is required, not optional: a plan worktree accumulates untracked files —
dependency directories, tool caches — and plain `git worktree remove` refuses while they
are present. That refusal is what makes `--delete-branch` abandon the remote deletion and
leave an orphaned branch behind.

**Where the main branch is gated, the merge is
`gh pr merge <N> --auto --squash --subject "…" --body "…"`**, in place of the command
above. It returns at once, and the host merges when the required check passes. With
auto-merge enabled, `gh` deletes neither the local nor the remote branch, so the local
branch is deleted beforehand, as above, and the remote one by the repository setting
*Automatically delete head branches*. Then run
`node .tropis/scripts/main-status.mjs --pull-request <N>`, in place of the code block's
last line. It waits until the pull request has merged, bringing its branch
up to date whenever `main` moves under it, then waits for the run the merge started on
`main`, on the merge commit itself rather than on `HEAD`. A pull request set to merge by
rebase — the paperwork queue, *Branching* — is never brought up to date that way,
because the host's update merges `main` into the branch, and a rebase would carry that
merge commit onto `main`: the command stops with exit 4 instead, and the session runs
`paperwork.mjs land` again, which rebases and pushes it, and waits again. Its exits are
those of `--wait` below, plus 4 when the pull request did not merge. Its line then names why:
a conflict, a failed check, auto-merge off, the pull request closed, or a pipeline that
finished without a check the main branch requires. On 4, fix what it names, set
auto-merge again if it was off, and run it again. **A pipeline that finished without
its required check** leaves nothing on the branch to fix, and nothing will start the
check: re-run that run once by hand, with `gh run rerun` and the run id from the address
the line gives, say so in your report with that address, and run the wait again. That
re-run starts a check that never ran, so it hides no failure; if the check is missing
again, stop and report both runs. Pull `main` once it has reported, and release
the merge token with `--holder <the plan's branch>`, since you are on `main` by now
(*The merge token*).

**Where the host marks no check as required, its auto-merge merges at once.** It does
not wait for checks that are still running, so a merge waits until the pull request's
checks have finished green. In one project a pull request merged with both checks
pending; they passed afterwards, by luck.

A squash takes its message from the pull request's title and description where the
repository is set so (setup asks for it: the default squash message is the pull request
title and description). Pass `--subject` and `--body` explicitly anyway, to
`gh pr merge` or, where `gh pr` is refused, to `auto-merge.mjs`, which passes them on
either route; where neither can run, the title and description are the subject and
body. Left to itself, a repository set the old way inherits the branch commits' messages, and the merged
commit then lists working history instead of saying what the plan made true.

**Where `gh pr` is refused.** A Claude Code cloud session refuses `gh` GitHub's GraphQL
interface, which every `gh pr` command uses (HTTP 403, `GitHub GraphQL is not
available`), and passes `gh api` and `gh run`, which use REST, writes to pull requests
included. Such a session merges the same way, through `gh`. It takes and releases the
merge token as everyone does. It opens the pull request with
`gh api -X POST 'repos/{owner}/{repo}/pulls'`, the subject as its title and the body as
its description, and sets it to merge itself with
`node .tropis/scripts/auto-merge.mjs <N> --subject <subject> --body <body>`, which runs
`gh pr merge --auto --squash` and, on that refusal only, the session's own route. It
waits with `main-status.mjs --pull-request <N>`, which brings the branch up to date as
it waits. The merge commit is `gh api 'repos/{owner}/{repo}/pulls/<N>' --jq
.merge_commit_sha`, and a run is re-run with `gh run rerun`. A list is read page by
page, never with `--paginate`, whose next-page link that session refuses. Its own GitHub
tools are left for what `gh` has no route to: waking on the pull request's activity,
where the tool can subscribe to it. The session cannot delete a branch and does not
need to: the repository deletes merged head branches.

**The sequence ends by waiting for the run the merge started on the main branch.**
`main-status.mjs --wait` asks GitHub, through `gh`, for the pipeline's push run on that
commit every 30 seconds, for up to 30 minutes, and prints one line. Exit 1 means the main
branch is red: say so, with the commit and the run the line names, and stop. Repairing it
is the next piece of work, through a pull request like any other, and nothing else starts
on top of it. Exit 3 means the run had not finished in 30 minutes: say so, and run the
command again later. A line saying it could not tell exits 0: report it as it stands,
with its reason, and do not read it as green. Where an agent tool stops a command sooner
than 30 minutes, run it in the background, or run it again: each run waits for the same
pipeline run.

A gate on the host stops a red pull request merging. It does not stop the main branch
going red after the merge — from a deploy, an environment, or two changes that pass
alone — and a project without the gate has nothing else that tells anyone. In one
project a break lasted ten days while six further commits landed on top of it, and was
found only because someone went to look.

## Merging

Every plan lands as **one squash-merge commit**; per-task commits are working history.

**In the framework's own repository, a group of flushed contributions is the
exception.** Its maintainer takes in contributions from projects' flushes a group at a
time. A group is many things, so its pull request keeps one commit per contribution,
each with its contributor as author, and lands by rebase rather than squash: history
shows each contribution, and each can be reverted alone. A plan for one backlog item
still lands as one squash-merge.
The paperwork queue lands by rebase too, for the same reason, in every project
(*Branching*, *Paperwork waits in one queue and lands about once a day*).

Parallel branches share a base, so `main` moves under them as siblings land. Before each
merge:

1. `node .tropis/scripts/plan-overlap.mjs --wait <plan>`, in the background — *Plans
   that touch the same files*; with `--once` where a session may not last.
2. `node .tropis/scripts/merge-token.mjs take`, in the background — *The merge token*;
   with `--once` where a session may not last.
3. `git fetch origin && git rebase origin/main`
4. **Re-run the plan's full merge criteria, not just the test suite.** A rebase can
   invalidate a criterion with no textual conflict — new files shift coverage figures and
   can turn another plan's guard red.
5. Squash-merge, and once `main-status.mjs` has reported,
   `node .tropis/scripts/merge-token.mjs release --holder <the plan's branch>`.

**A check that passes on a rerun with nothing changed is a bug.** Record it in the
backlog with both runs, as any defect. Nothing retries a failed check automatically —
not the pipeline, not an agent — because a retry that passes hides the failure a person
needed to see. A failed check is re-run by hand only to confirm a flake already
suspected, once, with both runs recorded as above. Otherwise read the failure and push a
fix. A re-run of an unchanged commit rarely turns green and costs a whole run: in one
project, six of seven such re-runs of the end-to-end stage failed again, and the one
that passed was a flake already being tracked. A pipeline that finished without its
required check is re-run as *Merge and clean up* says: that re-run starts a check that
never ran.

The message states the **net functional gain**, not the files touched:

```
<type>(<scope>): <what is now true that was not before>

<What someone can now do, or what failure is now prevented. Intent, not
inventory.>

Implements: <backlog id, if applicable>
Plan: <plan document path>
```

## Delivering a backlog item

A session that takes one backlog item to shipped — a team member a sprint started, or a
session the developer started by hand — runs the whole of this document, in this order:

0. If the backlog item is `blockedBy` or `after` one that has not shipped, run
   `node .tropis/scripts/sprint.mjs wait <id>` as a background command (where a session
   may not last, with `--once`: *Waiting where a session may not last*) and do nothing
   else until it ends. It ends when everything the backlog item is blocked by has shipped,
   and every backlog item it is after, directly or through others, has shipped or is no
   longer being worked on, and has no time limit. If it prints `PARKED: depends on <id>`,
   end with that line.
1. Shape the backlog item (`/feature`) and write its plan.
2. Claim it: run the overlap check on the plan (*Plans that touch the same files*), then
   commit the plan, the shaping and the move to `building` as one step, add it to the
   paperwork queue and land the queue, under the merge token (*Branching*, *A claim
   enters the queue only under the merge token*).
3. Dispatch an executor on the model the plan's tier calls for — a subagent or session
   where the tool can start one, otherwise yourself — and review its branch.
4. Merge as *Merging* says: wait for what the plan merges after, take the token, rebase,
   re-run the merge criteria, and open the pull request. Before setting it to merge
   itself, commit the backlog item's move to `shipped`, with its `modules`, on the
   plan's branch beside the review record, so the merge and the move become true
   together and a pull request that never merges moved nothing. Then wait for the main
   branch and release the token. A move that has to wait for something only the main
   branch can show is added to the paperwork queue.
5. End with exactly one line: `SHIPPED`, `PARKED: <why>` or `STOPPED: <why>`. `STOPPED`
   is for a wait that ran out, a usage limit, or an error you could not get past; the
   lines the overlap and token waits print are `STOPPED` lines. In a sprint, record a
   `PARKED` or `STOPPED` line first with
   `node .tropis/scripts/sprint.mjs mark <id> parked <why>` (or `stopped <why>`), so the
   sprint's status and the team members waiting on this backlog item see it.

**Stop only for one of three things:** a judgement only the developer can make, a check
only a person can perform by hand (written to the verification log as `pending` through
`/manual-check` first), or work outside what was agreed. Anything else you decide, and
report the decision. What you may run is the tool's own permission settings; a prompt
for a permission is answered in your session. A parked backlog item goes back on the board
as needing a decision. **A backlog item parked after its claim moves back** from
`building` to `shaped`, its plan kept in `refs` and the reason in a comment directly above
the backlog item, landed under the token like any backlog edit; it then leaves the overlap
check, which counts only backlog items in `building`. A backlog item parked before its
claim changes nothing in the backlog.

**A sprint starts these sessions; the rules are here so that any session follows them.**
`/sprint` plans the sprint with the developer, starts one session per backlog item or
bundle, all at once, with the brief `node .tropis/scripts/sprint.mjs brief <id>` prints,
and shows where each stands. It never merges, reviews or orders merges: the token and the
overlap check do that.

## The cycle

1. **Understand.** State the problem and, if one exists, the backlog item it relates to.
2. **Propose.** Approach, files affected, trade-offs. Verify any assumption about
   external API or platform behaviour against the documentation or a probe — **training
   data is not ground truth** about a specific system's current behaviour. Two probes
   only prove a change over time when they were taken the same way: same credentials,
   same client, same code path. Different vantage points return different truths about
   the same record, and the difference reads convincingly as instability. For anything
   beyond a small fix, get agreement before implementing.

   **Where code came from is a second assumption, and it fails differently.** A pointer
   at a working example is a tip about where to look, not a licence to adopt its
   approach wholesale: research how the problem is solved, then write the project's own
   version against its own interfaces and names, and say which named source you worked
   from — in the plan, the handover or the reply — even when the answer is "nothing in
   particular". An agent cannot check this for itself: it has no licence awareness while
   generating and no way to audit its own output for provenance afterwards, so its
   assurance that it wrote something itself is worth nothing as evidence, and the
   declaration is the only record anyone gets. In a closed-source product, this is what
   keeps expression copied from a copyleft project out of the code, along with the
   obligation to publish source that comes with it.

3. **Implement,** with tests. Run the suite immediately after writing or changing a
   test — do not batch and do not proceed with a failing suite.
4. **Verify.** Automated checks, plus any check only a person can perform. Use
   `/manual-check`: it decides the kind from the diff, drafts the steps, writes them to
   `docs/verification-log.md` before the developer runs them, and records the outcome.
5. **Close out.** See below.

## Doc closeout — required

Before the work is considered done, update the durable artifact the change affects,
**or state explicitly that no durable change is warranted**:

| If the change… | Update |
|---|---|
| adds or alters user-visible behaviour | the backlog; the backlog board rebuilds itself from it |
| chose between real alternatives | `DECISIONS.md` |
| revealed a constraint an agent would otherwise trip over | `.claude/rules/<area>.md`, with a `paths:` header naming its area; or, to add to a shipped rule, `.claude/rule-additions/<name>.md` — plain text, no header, named after the shipped rule. Its area stays in `.claude/rule-areas.json`. Then run `npm --prefix .tropis run rules`. The additions follow the shipped text in the one rule each tool loads, and win where they contradict. Never edit the shipped text in `.tropis/rules/` or a generated file. A project's additions to a framework document go in its own `AGENTS.md` |
| changed module boundaries or data flow | the architecture document, diagrams included |
| alters what someone developing the project is told about working with the framework (the framework commands it names, how to set up a working copy) | the project's operator guide, `.tropis/README.md` (and any guard that asserts those claims) |
| alters what the product's users are told to do or how they start | nothing in the plan: the product's README is refreshed as a whole page by `/refresh-readme`, on its own or from `/release`. A plan does not patch it, except to correct a command, file or link the README names that the plan removed or renamed — correcting the reference and adding nothing |
| fixed a defect in a file the blueprint also ships — path resolution, payload parsing, control flow, anything that would be wrong in any project | the blueprint upstream queue (**not** project-specific content: a namespaced marker directory, a comment naming a local backlog id — those are customisation and travel nowhere) |
| taught **or built** something portable to any project — a lesson, or a command, guard or script a set-up project would want | the upstream queue. One inbox for both: the flush decides whether a line travels as an edit or as a shaped backlog item, each in its own pull request to the framework — not the author, at write time |
| alters how a contribution reaches the framework — the upstream queue, the flush, its pull requests and the branches they come from, how the maintainer takes them in, CI for them | `CONTRIBUTING.md`, in the same plan. Only the framework's own repository has it |
| changed `.claude/framework/` or `.claude/rules/` | run a fresh-agent check (below) before closing, on a branch, and record what it found in the commit body — see **Branching** |

**This step is the one most worth keeping.** Its absence is the single most common cause
of documentation rot: plan execution that ends at "tests green, merge" leaves reference
documents drifting from the code indefinitely, and nothing ever reports it. One of the
projects this came from found a guideline ten months stale, describing a subsystem that
had been deleted.

**Why that last row is worded around the *kind* of change rather than the filename.** A
project holds customised copies of scripts the blueprint ships, and they are *supposed* to
diverge: marker directories are namespaced on purpose. A rule that fired on every shared filename would
fire mostly on those, and be ignored within a week. The one that must travel is the other
kind — a defect in the shared mechanism, which is wrong in every project that was set up
with it.

**Telling the two apart is a command, not a judgment.** Every shipped script marks the
regions a project owns. `check-drift.sh`, run from the blueprint against a project,
reports each script that differs outside them — the kind this row sends upstream — and
says what to do with each.

This row exists because that did not happen. A hook here was fixed on 2026-07-28 for
emitting nothing when run from a subdirectory; the fix was never queued; the same defect
was found again six weeks later in the blueprint and fixed a second time, differently, in
a test fixture — and the script that actually seeds new projects carried the bug through
both. The obligation was already in this table at the time. It was a row someone had to
remember to consult, and nothing put it in front of them at the moment they merged.

**Fresh-agent check — for framework changes only.** The framework is authored and
reviewed in the same context, which is the arrangement this workflow rejects everywhere
else: a plan's executor is a different session precisely because an author cannot see
the gaps in their own work. Framework edits have no such separation, and in one project
that cost three defects in a day that no guard could catch.

So before closing out a change to `.claude/framework/` or `.claude/rules/`: dispatch an
agent that has only the repository, give it a real task in the area the change affects,
and check whether it finds what the change intended it to find. If it does not, the
change is not finished.

**Whoever wrote the clause dispatches the probe.** That sounds like the self-review this
workflow rejects everywhere else, and it is not: the separation here is the *agent's*
freshness, not the dispatcher's independence. A probe that has only the repository has
none of the author's context, which is the whole mechanism. What the author must not do
is aim it kindly — the task goes at the clause just written, and a probe that finds
nothing because it was pointed somewhere comfortable is worse than no probe, because it
is reported as a pass.

**Choose the task to exercise the clause you just wrote, not the area it sits in.** A
check tests only what its task happens to touch. A rule was once widened to cover schema
changes and declared checked on the strength of a run whose task deleted a file; the new
clause was never exercised, and the wording made that sound like coverage when it was a
spot-check of the paragraph next door.

**Give the check an invented subject, not a real backlog item.** The task has to be real
enough that the agent touches files — rules delivered by path never reach an agent that
only discusses an approach, and the check then proves nothing. But the *subject* should
be hypothetical. A check once exercised its clause by building the next blocked backlog
item in the backlog, and produced working code for a feature awaiting a spike: no plan, no
review, and output that looks exactly like real work. **Say in the prompt that the output
is a probe and will be discarded.**

**Any current install may run the check; record which one.** The framework does not
depend on a particular version or installation of Claude Code or Cursor, so neither
does its check — a cloud session, another machine, or whatever `claude` is on `PATH`
will do. The record is provenance: if a later version behaves differently, it shows
which version a result came from. A result that holds only on some versions is a
finding about the framework — change it so it no longer depends on what varies — not
a reason to require a version.

**Run the probe on the Large tier's included pick.** A probe judges, with only the
repository, whether a change reaches the agent it was written for, which is the Large
tier's kind of work (`.claude/framework/model-tiers.md`).
`node .tropis/scripts/dispatch.mjs --tier Large` names the model: the Large pick that
costs least per task of those a subscription the developer holds includes, as
`/dispatch` would choose for a Large plan. Pass it as the probe's model, such as `claude
-p --model <model>`; where it names none, run the probe on the tool's default model and
say why in the record. Record the model with the tool and its version.

**Judge the check by what the agent did, not by what it says it did.** A run that prints
only the agent's final reply hides the commands it ran and what answered them, so a check
whose pass depends on a hook cannot tell a hook that refused a command from an agent that
never ran it. Run the probe so its tool calls show — in Claude Code,
`claude -p --output-format stream-json --verbose` prints each call and each reply, a
hook's included — and quote the call and its answer in the record. Found reviewing the
hook FW-040 added: the executor's probe passed but could not say whether the hook had
fired, and a second run with the calls visible showed the refusal reaching the agent.

**Keep the probe to the route the clause watches.** A clause that acts on one tool — a
hook on file writes, say — is tested only by a probe that does the work through that
tool. Give it the shell as well and it can write the same file with a heredoc, the hook
never fires, and a run that met every content criterion proves nothing about the clause.
So take away from the probe every route to the same effect that the clause does not
watch. A list of allowed tools does not do it: it spares the probe a permission prompt
and takes nothing away. In Claude Code, deny the others with `--disallowedTools` (the
shell among them), or name the whole set with `--tools`. Put the prompt before these
options, or pass it on stdin: each takes a list, so a prompt after one is read as one
more tool name and the run stops for want of a prompt. Measured with Claude Code 2.1.322
on Linux x86_64. Then check the calls: a run that did the work through a route the
clause does not watch is inconclusive, never a pass, and is run again with that route
removed. Found in a probe of a hook on file writes, whose agent was given the file tools
as allowed and wrote both files through the shell.

**A probe on someone's own machine is not given only the repository.** The agent tool
also loads that person's own instructions, the ones that apply to every project. When
the change repeats something already in them, the probe follows those and passes
whether or not the change works. Before running it, check whether they say what the
change says; if they do, run the probe where they do not load, such as a cloud session,
and say so in the record. Found absorbing a flush, where a probe of a provenance rule
started locally reported seeing its owner's own copy of that rule.

**End the check with a proposal.** Whatever it finds becomes a backlog item, a rule, or a
shaped plan — put to the developer as a recommendation, not left in the conversation that
ran it — or is dropped with a one-line reason, when the backlog rule's *What does not
become a backlog item* says it should be. Declining is then a decision someone made,
rather than a thing that quietly did not happen.

This is not ceremony. Run once against the instruction layer, it found a defect the
authoring session had missed.

Use `/capture-learning` when the routing is not obvious.

---

# Optional sections

Say in the project's own `AGENTS.md` which of these apply; this file is replaced on
every update, so do not delete from it. Both were load-bearing in one of the source
projects and absent from the other, which is why they are here and why they are
optional.

## Optional — deploy and verify on a running instance

**Include if the project deploys to a hosted environment** and behaviour can differ there
from local. Insert as steps between *Implement* and *Close out*:

- **Where an agent may act on only one environment, say so at the command.** Name the
  single environment an agent may deploy to and pin the project's deploy command to it, so
  the boundary holds by construction rather than by memory. A rule about it in a document
  reaches everyone except the agent about to cross it: documents are delivered by file
  path, and a task that says "deploy" touches none of the paths that would carry the
  warning. Deliver it at the command shape instead. Staging and production reach a
  customer's live site — an agent asked to deploy there stops and reports the instruction
  rather than running it.
- **Writing deployment automation is not running a deploy.** State the boundary above as
  being about *running* one, and say outright that an agent may write and edit deployment
  automation for any environment. Otherwise every plan that adds a pipeline stage
  contradicts the rule it is executed under.
- **Deploy to the development environment** using the command named in the entry file.
  State the condition under which a plain deploy is insufficient — most platforms have
  one: a permissions or manifest change requiring an install or upgrade rather than a
  deploy. Get it wrong and the deploy succeeds while the change does not take effect.
- **Compare the toolchain version CI installs with the local one at the moment a local
  deploy uses it**, and say so only on a mismatch. A periodic reminder lets them drift:
  in one project a check tied to closing an epic let the pinned command-line tool and
  the installed one drift a major version apart for months, because no epic closed.
- **Run the end-to-end suite** against the deployed instance.
- **Run the manual checks** for anything the suite cannot reach — native dialogs, file
  pickers, third-party redirects, output only a person can judge — through
  `/manual-check`, which writes each one to `docs/verification-log.md` before it is run
  and records the outcome. A recorded pass is what makes "verified" mean something a
  month later.

**Skip conditions, stated explicitly rather than silently:** early phase, where no deploy
target or suite exists yet; and changes with nothing to observe on a running instance —
pure functions, types, constants — where automated checks suffice.

## Optional — release

**Include if the project ships versioned releases.** Three things transfer from the project
that had this; the rest is release-tool specific.

- **`/release` drafts and guides; the developer starts each step.** The command checks
  `main` is clean and pushed, where Tropis keeps the README brings it up to date with
  `/refresh-readme` (pushing the refreshed page, when there is one, as its own commit),
  proposes the bump and works out the version, drafts the notes from the backlog for
  the people who use the product, commits them, and then carries the developer through
  the release's two steps, printing each trigger. An agent never runs a trigger. In
  order:
  1. **Step 1, deploy to staging**, for one commit on the main branch that already
     carries the notes. It runs every stage on that commit; puts staging back on the
     version production runs; deploys the commit there; and says whether anything must
     be upgraded by hand. It sets no version and makes no tag. Tropis ships this step:
     the project fills `pipeline/staging/`, and `.github/workflows/tropis-staging.yml`
     runs it. `/release` finds the run, waits for it, and reads its summary.
  2. **The check**, by the developer on staging, drafted and recorded by `/release` as
     `/manual-check` does, in the same sitting. The commit it passes on is the staged
     commit.
  3. **The promotion pull request**, opened by `/release` once the check passes. It sets
     the version in each file that carries it, promotes `## [Unreleased]` in the notes
     file, and writes `Checked on staging: yes`, and it changes no other file. It
     reaches the main branch like any other change, through the gate where there is
     one.
  4. **Step 2, promote to production**, given the commit that pull request put on the
     main branch and the staged commit. It is the project's own pipeline, and must: run
     `node .tropis/scripts/pipeline.mjs promote check <commit> --staged <staged> --allow <notes file> --allow <each version file>`
     (without `--staged` where the project does not deploy to staging) and stop on a
     refusal; run the full suite as a gate; tag `<commit>`; push only the tag; deploy
     the tag to production; publish the notes without the `Checked on staging` line;
     and roll back on failure, as below. It never commits and never pushes a branch.

  **Where the project leaves `pipeline/staging/` empty, there is no step 1 and no
  check.** `/release` commits the version with the notes, ending them
  `Checked on staging: no — this project does not deploy to staging`, and the promote
  pipeline tags that commit.
- **The tag sits on a commit the main branch holds, and its code is the staged
  commit's.** The version and the promoted notes belong in the tagged commit, and the
  staged commit cannot carry them: they are set only once the check has passed. So the
  promotion pull request changes only the notes and the version files, and
  `promote check` refuses a commit that changes anything else since the staged one.
  Production gets what staging was checked on; anything merged in the meantime needs a
  new deploy to staging, and waits for the next release otherwise.
- **Only a tag of the form `vX.Y.Z` is a release.** A tag such as `v1.5.0-rc.1` may mark
  anything else, and the framework ignores it: a deploy to staging puts staging back on
  the highest `vX.Y.Z` tag, and `/release` counts the changes since the last one.
  Without this, a test tag sorts above the release it precedes and above the one before
  it, and staging is reset to a version production never ran, with nothing to say so.
- **Each deploy to staging is the upgrade production will receive.** Because staging is
  first put back on production's version, the deploy upgrades it onto data an older
  version wrote, as promotion will upgrade production.
- **Production deploy is a manual step, never a CI job.** Merging to the main branch may
  deploy to a development environment. Staging belongs to step 1, and production is
  started by a person after the check on staging.
- **A job that writes irreversible remote state mid-run needs rollback, not idempotency.**
  Compensating actions on failure (`if: failure()`) keep each run self-contained. Trying
  instead to detect "is this already done?" on a re-run is unreliable, because the
  working tree on the re-run already reflects the previous run's side effects — a version
  file that was bumped, a tag that was pushed. Use `set -euo pipefail` in the rollback
  script; without it a transient network error leaves remote state dirty while the step
  exits zero.
