# Settings for Nest Protect — working with the framework

This project is developed with Tropis, the agent-project framework, set up inside this
repository: rules, commands and hook wiring in `.claude/`, the framework's code and
checks in `.tropis/`, the backlog in `feature-catalog.yaml`, specs and plans in
`docs/superpowers/`. All of it is committed, so a clone is a working copy.

## Setting up a working copy

    npm --prefix .tropis ci

A plan's worktree needs the same before its suite can run, and the prompt `/dispatch`
prints says so for each worktree a plan creates. When this project needs more than the
line above — a submodule, its own dependency install, a second tools package — write
every command, in order and one per line, in `.tropis/worktree-setup.txt`, the line above
included: the file replaces it rather than adding to it. Lines starting with `#` are
comments. An update moves one from `.claude/worktree-setup.txt` into it, and otherwise
never touches it.

An agent creates every branch in a worktree of its own beside this folder, never in this
folder: two sessions sharing it would move each other's branch. A hook refuses
`git checkout -b`, `git switch -c` and `git branch <name>` here and prints the command
that creates the worktree instead. Your own commands in a terminal are not affected.

`.tropis/project.json` holds the project's own settings: `name`, `public`, `ungated`,
`timeZone` and `testPatterns`, an array of globs for test files beyond the usual
conventions, which a plan must mark when it edits one that exists.
No update replaces it; an update moves an older `.claude/project.json` into it.

The display name is `{ "name": "…" }`. Setup writes it when it is given one; the backlog
board is titled with it, and with this folder's name when the file lacks it.

**Plans are dated on your calendar.** A plan's file name starts with the day it was
written, and a check refuses one dated after today. Today is the UTC date unless the
file names a time zone, as `{ "timeZone": "Europe/Rome" }` (an IANA name). Name yours if
you work far from UTC: otherwise a plan written in the first hours of your day is
refused until UTC reaches the same date. A name that is not a time zone fails the check
and says so.

**If the repository is or will be public**, say so in that file, with `"public": true`
beside any key already there. Setup asks and writes it; a project that goes public later
writes the same key. Then the agent is told at every `git commit` and `git push` to read
what is going out for private material — people's names, customers, another project's
name or internals, home paths, hostnames — and to ask you before going on if it finds any;
a review record's *Found* opens with a `Public exposure:` line; and `/release` lists
anything private in the release window before drafting the notes. Without the key, or
with anything but `true`, none of this happens.

## What to type

    npm --prefix .tropis run next

`/next` is a report. It does not start the next command. The board is two files built
from the same data. `docs/backlog-board/BOARD.md` is committed: anyone opens it in a clone
or on the host's web page, every open backlog item under its band and the closed ones
after them. `docs/backlog-board/index.html` is the same board as a page to open in a
browser, and is never committed. A commit rebuilds `BOARD.md` and stages it, through the
git hooks that `npm --prefix .tropis install` writes, so the commit that changes the
backlog carries it; the hooks rebuild the page at each commit, merge, checkout and rebase.
The project's checks fail while `BOARD.md` does not match what it is built from.
`npm --prefix .tropis run board` rebuilds both at once, such as after an edit not yet
committed, and is also how a merge or rebase conflict in `BOARD.md` is resolved: rebuild
it and commit it. Where the install found a hook of your own, or `core.hooksPath` set, it
wrote nothing there and printed the line to add.

Each backlog item on the board expands to its acceptance criteria and the test levels
that cover each: sanity, unit, integration, end-to-end and by hand. A criterion of a
building or shipped item that nothing covers is a gap. A test names the criterion it
covers in a comment of the form `covers <level>: <backlog id>#<criterion number>`,
several separated by commas, numbers counting from 1, and the project's checks refuse one
that names nothing. The by-hand level is the passed entries of `docs/verification-log.md`.
Line and branch coverage is your test tool's own report; Tropis measures nothing itself. A
stage script that measures writes it into `coverage/<stage>/`: `lcov.info`, in LCOV, which
most coverage tools write, plus whatever the tool writes beside it, such as its HTML
report. The pipeline keeps the folder as the run's artifact `tropis-coverage-<stage>` and
shows each file's lines and branches on the run's summary page. After a local run,
`node .tropis/scripts/coverage-summary.mjs <stage>` prints the same table, and the folder
holds the report to open. `coverage/` is ignored by git.

`/refresh-board` walks through banding and refreshing it; `/next` shows product work
and framework work as two streams, each with its next step: dispatching the plan that is
waiting, or writing one. With bands written it suggests by band, and by value over effort
points inside one, lists the ideas banded A or B to shape, and says when an epic under way
lost its turn. It names `/flush-upstream` when the upstream queue holds three entries, or
has one waiting and was last flushed more than 14 days ago. Before merging a change to
`.claude/` or `.tropis/`, run the framework's checks:

    npm --prefix .tropis test

They check the backlog's fields and invariants; the rule areas and the generated rules;
the installed files; the entry file; the references in the instruction pages; dated
documents; plans, review records and delivered backlog items; rule claims and temporary
clauses; and the upstream queue after a flush. A release that adds a check can turn this
project's checks red on something that was always wrong; the check's message names it.

`/next` opens with one line on the main branch: whether the last finished run of the
pipeline there passed or failed, naming the commit and, when it failed, the run. The
isolation helper that `/dispatch`'s prompt runs prints the same line before it creates a
worktree, and creates it either way, and the workflow's merge sequence ends with
`node .tropis/scripts/main-status.mjs --wait HEAD`, which waits for the run the merge
started and exits non-zero when it fails. On a gated main branch,
`node .tropis/scripts/main-status.mjs --pull-request <N>` does the same for a pull
request set to merge itself. It waits until it has merged, bringing its branch up to
date when `main` moves, and says why when it did not merge. A pull request set to merge
by rebase is not brought up to date that way: it stops and says to rebase the branch and
run it again. Run
`node .tropis/scripts/main-status.mjs` for the line alone. Each asks GitHub through `gh`, for push runs of
`.github/workflows/pipeline.yml`; where it cannot — no `gh`, not signed in, an origin that
is not on GitHub — it says it could not tell, and why.

`node .tropis/scripts/auto-merge.mjs <N> --subject <subject> --body <body>` sets a pull
request to merge itself as a squash, with that subject and body: through
`gh pr merge --auto`, or, in a Claude Code cloud session, which refuses `gh` GitHub's
GraphQL interface, through that session's own route. It prints one line and exits
non-zero, saying why, when the pull request was not set.
`node .tropis/scripts/auto-merge.mjs <N> --rebase` sets it to merge by
rebase instead, keeping each of its commits on `main`, and refuses unless the pull
request is prose by the pipeline's own plan: the paperwork queue lands this
way (`.claude/framework/workflow.md`, *Branching*).

`node .tropis/scripts/paperwork.mjs add` puts a session's paperwork steps, each a
commit of prose by the pipeline's own plan, on one queue on `origin`, the branch
`tropis/paperwork`; `paperwork.mjs land` rebases the queue on `main`, opens its pull
request and sets it to merge itself by rebase; `paperwork.mjs` alone says how many
steps wait and whether the oldest is a day old, when the queue is due to land
(`.claude/framework/workflow.md`, *Branching*).

`node .tropis/scripts/ci-minutes.mjs <from> <to>` says what the pipeline cost per
merged pull request between two dates: the billed minutes of every run created in
those days, each job rounded up to a whole minute as GitHub bills it, divided by the
pull requests merged into the main branch in the same days, split by workflow and by
job. Add `--compare <from> <to>` to see a second window beside the first, for
example the month before and after a change. Minutes are counted as on a Linux
runner. On a public repository nothing is billed, and it says the figures are what
the runs would cost. It asks GitHub through `gh`, page by page, and tries each call
three times before it says it could not tell.

`.github/workflow-triggers.yaml` records every automatic trigger of your own
workflows (every event but `workflow_dispatch` and `workflow_call`): how often it
starts, what it bills for each merged pull request, and why. The framework checks
fail, naming the workflow and the event, on a trigger it does not record, an entry
for a trigger that is gone, any `workflow_run`, and a `push` or pull request trigger
with no branch, path or tag filter outside `pipeline.yml`; an entry's `exception`
lets one of the last two through, saying why. `.tropis/templates/workflow-triggers.yaml`
holds the entries for the pipeline's own triggers.

When two plans are built at once, `node .tropis/scripts/plan-overlap.mjs --claim <plan>`
runs as a backlog item moves to `building`: where the plan shares a file with a plan
already in `building` it writes `Merges after` into the plan's header, and `node
.tropis/scripts/plan-overlap.mjs --wait <plan>` before the merge waits until those backlog
items have shipped. The backlog, the bands file, the board, the release notes and the
decision record do not count as shared.

Pull requests open one at a time, under a merge token on `origin`, the branch
`tropis/merge-token`:
`node .tropis/scripts/merge-token.mjs take` before a session opens one, waiting while
another holds it, and `release` once `main-status.mjs` has reported. Sessions waiting
for it form a line, and a free token goes to the one that has waited longest. To make every
session wait — while you run something by hand, say — run
`node .tropis/scripts/merge-token.mjs take --hold`, and `release --hold` after; `/release`
does this itself. `node .tropis/scripts/merge-token.mjs` alone says who holds the token
and for how long, as the second line of `/next` does. A project that took an earlier
release has the old token at `refs/tropis/merge-token`; once every checkout runs this
release, delete it with `git push origin :refs/tropis/merge-token`.

`/sprint` plans a sprint with you and runs it: it proposes about 20 effort points from
the top of the ranking, you agree the backlog items and their order, and when you say to
start it starts the whole team at once, one session per backlog item or bundle, each of
which delivers its backlog item through the workflow, waits by itself for what it depends
on, and merges its own work under the merge token. Each team member started as a session
starts on the model the sprint names: the Large pick that costs least per task of those
your subscriptions include; a cloud session, which has no local record, is told them by
setting `TROPIS_SUBSCRIPTIONS` (`Claude Code: Max; Cursor: Pro`) in its environment's
settings. Ask it where the sprint stands at any time; team members that need you come
first, then any that has not moved for an hour. `node .tropis/scripts/sprint.mjs status` prints the same from the shell; the
agreed sprint's record is the branch `tropis/sprint` on `origin`, which nothing deletes (a
project with no `origin` keeps it in a file under `.git/`).
Team members can also start in the other tool's command line:
`node .tropis/scripts/sprint.mjs launch <id> --tool cursor` (or `claude`). They start on
the Large tier's pick in that tool when the model picks give its command-line name.

## Where the framework lives

This project was set up from the framework at `https://github.com/fcapurso/tropis`. General adoption,
the development cycle, and maintenance after setup are documented there — start at
its README, not by copying those pages into this repository.

Before taking a release, `node scripts/check-version.mjs <project>` from your Tropis clone at that tag says whether it is safe, safe with these steps, or not now — not now means do not take it yet and look at the checks it names as failing because of the release; checks already failing before the release are listed apart and do not count against it — and it changes nothing in the project.

To take a newer release, check out its tag in your Tropis clone and run
`node scripts/take-version.mjs <project>` from it. The project must have no uncommitted
changes, and the command never commits. A `<path>.new` file means you had changed that
file: merge it into the file beside it and delete it; until you do, the installed-files
check fails. A command's fill-ins are carried by name, and the report's *Fill-ins* list
names any that is new, renamed, asks for something different or is gone, with the text
of one that is gone. Your own hook entries and other settings in `.claude/settings.json` are
kept. When a release stops shipping a rule you had edited or added to, your text is
kept as your own rule in .claude/rules/, with the area it had; delete it if you no longer
want it. Lines in `.gitignore` and `.gitattributes` are added only when missing, whether you
wrote yours with a leading slash or without one. To keep one of the framework's paths in
exported copies, such as `docs/readme/`, add a line such as
`/docs/readme/ -export-ignore` to `.gitattributes`, and no update excludes it again. A
breaking release asks for `--accept-breaking` after you read its notes. A
project set up before versions were recorded passes `--from` and the version it holds.
The framework's README has the details.

## The pipeline

Checks and deploys run through one pipeline. The stages, in order, are framework
checks, sanity checks, unit and seam tests, integration tests, end-to-end tests,
and deploy. Unit and seam tests run in-process with no outside service.
Integration tests talk to something real outside the code.

You own `pipeline/` at the project root. `pipeline/<stage>.sh` fills a stage, and
`pipeline/prose.txt` lists the files you count as prose, one pattern per line. A
stage with no script is empty and passes. Run one locally with
`node .tropis/scripts/pipeline.mjs run <stage>`. The run summary says what each
stage did, including why a deploy was held or skipped.

If the integration stage fails on GitHub, whatever `pipeline/integration.sh` wrote to
`integration-evidence/` at the project root is kept as an artifact named
`integration-evidence` for 7 days: a log, a response, a dump of the service it talked
to. A run that writes no such folder uploads nothing, and fails nothing for it.

On GitHub, a push to a pull request skips the four filled stages when only prose and
framework files changed since that pull request's last green run, and so does the push
to the main branch when its tree is what the merged pull request's green run tested;
that push still deploys. Framework checks run in the job that plans, before the
stages, every time except on that push to the main branch when its files are exactly
the ones the green run checked; deploy to staging runs every stage. When the plan starts no stage job and deploys nothing, as for a pull request of prose and framework files, the plan job also decides the gate and the run is one job: the gate job is skipped, which the required check `pipeline / gate` counts as passing, and it runs as before whenever the plan job did not pass its gate. This reads the
repository's runs and pull requests, so the workflow that calls the pipeline grants
`actions: read`, `contents: read` and `pull-requests: write`, as
`.tropis/templates/pipeline-caller.yml` does (the write is for the label described
below; read is enough for a project without `pipeline/branch/`);
`node .tropis/scripts/pipeline.mjs permissions` says what yours withholds. Where the check cannot ask, nothing is skipped
and the plan job's summary warns, naming the permission.

Each stage starts from a shallow checkout of the commit, with no submodules and no ref
for the base branch. The framework stage has `.tropis/` installed. A stage script that
reads git history, such as a file as it stands on the main branch, fetches that history
first; one that needs submodules fetches them first.

Put the commands that install the product's dependencies in `pipeline/install.sh`, not
in each stage's script. It runs once in a job, before the first of your scripts that job
runs — a stage, `pipeline/branch/` or `pipeline/staging/` — and locally before the stage
you run. On GitHub a job keeps what it installed: the `node_modules` beside each
committed `package-lock.json` or `npm-shrinkwrap.json` outside `.tropis/`. A later job
restores it when those lock files, `pipeline/install.sh`, the runner and the Node
version are all unchanged, and then `pipeline/install.sh` does not run; a changed lock
file installs from scratch. To keep another installed tool the same way, such as the
browsers a test runner downloads, add a line to `pipeline/keep.txt`: its path, a space,
and the file its version is read from, as in `~/.cache/ms-playwright package-lock.json`.
A change to that file installs it again. `node .tropis/scripts/pipeline.mjs keep` prints
what a job keeps and its key. Without `pipeline/install.sh` nothing is kept, and each
stage installs what it needs itself, as before.

To give each open pull request an environment of its own, fill
`pipeline/branch/` with `create.sh`, `deploy.sh` and `remove.sh`. Each receives
`TROPIS_ENVIRONMENT`, the environment's name, and `TROPIS_BRANCH`, the branch.
`create.sh` and `remove.sh` must succeed when run again, because the environment
may already exist or may already be gone. The name is the branch in lower case,
with anything that is not a letter or digit turned into hyphens, a `b-` prefix
when it would not start with a letter, and a short hash of the original name
when it would be longer than 24 characters. Work the name out with
`node .tropis/scripts/pipeline.mjs environment <branch>`, and deploy the branch
you are on by creating its environment, then deploying to it:
`node .tropis/scripts/pipeline.mjs branch create "$(git branch --show-current)"`,
then the same with `branch deploy`. Create is safe to run again.
Removing the environment when the pull request closes needs `closed` listed in
the `pull_request` types of `.github/workflows/pipeline.yml`.

GitHub starts no run for a pull request closed while in merge conflict, so its
environment would stay. To have such environments removed, add
`pipeline/branch/list.sh`, which prints the name of each environment that exists, one
per line; it receives the stage's secrets, as the other scripts do. The pipeline then
sweeps on every push to the main branch, and daily and by hand when
`.github/workflows/pipeline.yml` lists `schedule` and `workflow_dispatch`, as the
caller template does. Without `list.sh`, a push starts no sweep job. The sweep
removes, through `remove.sh`, each listed environment that a closed pull request of
the repository names and no open one does. It never
removes a permanent one, one no pull request names, or one whose pull request closed
less than an hour ago, which that pull request's own run removes.
`node .tropis/scripts/pipeline.mjs branch sweep --dry-run` shows what it would remove;
it needs `GITHUB_REPOSITORY` and a signed-in `gh`. A failed sweep on a push does not
turn the main branch red, and shows on the run.

Creating a pull request's environment first labels the pull request
`tropis-environment`, and only a closing pull request with that label starts the
job that removes an environment, so a pull request that never had one costs nothing
when it closes. Labelling needs `pull-requests: write` in the workflow that calls
the pipeline, as `.tropis/templates/pipeline-caller.yml` grants; without it, the
environment is not created and the job says why. An environment whose pull request
lost the label, because someone removed it or it was created before the label
existed, is left to the sweep, so a project with `pipeline/branch/` wants
`list.sh`.

A pull request whose files are all prose or framework, counting every commit on it
and not only its net diff, gets no environment: no job creates one, and closing it
starts no job. The first push that gives it other changes creates the environment,
once GitHub says the pull request is still open; that reads the pull request with the
`pull-requests: read` the calling workflow grants. Where the pipeline cannot tell,
because a commit it needs cannot be fetched, it creates and removes as before, which
is why `create.sh` and `remove.sh` must succeed when run again.

A push to an open pull request cancels that pull request's run still in progress for
an earlier push, through the `concurrency` block in `.github/workflows/pipeline.yml`.
Opening, reopening and closing a pull request, a push to the main branch and the
scheduled and by-hand sweeps are never cancelled. The pull request's required check
comes from the newest run; a cancelled run's gate fails on a commit that is no longer
the pull request's head, and holds nothing. When the cancel cut short the creation
of the environment, the next push creates it. A stage cancelled mid-run gets no
teardown: if one of yours writes to a shared service, keep its record of what it
wrote off the runner, as the tests rule says, or delete the block to turn the cancel
off.

A pull request that is a draft starts no job: the pipeline runs once it is marked
ready, so the pushes made while the work is unfinished cost nothing. To have one run
while still working, mark it ready and convert it back to a draft once the run has
started; converting starts nothing, and the run goes on. The run that marking it
ready starts creates the pull request's environment unless a green run of that pull
request already had code, and skips sanity, unit, integration, the end-to-end stage
and the deploy when the code is the code such a run passed on. To prove a test on a
draft's environment, mark it ready once so its run creates the environment, then use
the one-test workflow below: an environment the one-test run creates on a draft that
was never ready carries no label, so its close does not remove it and the sweep does.
While it is a draft it holds no merge token: it takes the token when it is marked
ready, as `.claude/framework/workflow.md` says.

A stage that uses something every run shares, such as one test account or one site,
fails at random when two pull requests run at once. Give it the stage lock: in its
script, run the commands that use the shared thing as
`node .tropis/scripts/stage-lock.mjs run <name> -- <command>`, with one name per shared
thing, such as `test-account`. Runs then take turns. A stage that uses only its own
environment, or nothing shared, needs no lock. A `concurrency` group does not do it:
GitHub keeps one running and one pending job per group, and a third run's job cancels
the pending one instead of queueing behind it.

The lock is the branch `tropis/stage-lock/<name>` on `origin`, so the workflow that calls
the pipeline must grant `contents: write`, and `actions: write` for the re-runs below:
add them to the permissions in `.github/workflows/pipeline.yml`. While the command runs,
the lock records a heartbeat every minute. A job that is cancelled stops without a word
to its scripts, so a run that finds the heartbeat five minutes old breaks the lock and
takes it. A run that cannot have the lock within two minutes (`--wait <minutes>` changes
it) does not hold a billed runner waiting: it fails, listed on the lock, and whoever
releases the lock re-runs that run's failed jobs. A re-run GitHub refuses stays listed
for the next release. `node .tropis/scripts/stage-lock.mjs status <name>` says who holds
the lock and which runs wait for a re-run.

When the branch slot is filled and `pipeline/end-to-end.sh` exists, a pull request's
end-to-end stage tests that pull request's own code in its environment. It starts
once sanity, unit and integration have passed or were empty and the environment
exists, deploys the head commit with `deploy.sh`, and runs `end-to-end.sh` with
`TROPIS_ENVIRONMENT` and `TROPIS_BRANCH` set, while no other run can deploy to that
environment. The run then does not deploy the same commit again. If the stage fails,
whatever it wrote to `end-to-end-evidence/` is kept as an artifact for 7 days. Run it
locally against an environment with
`node .tropis/scripts/pipeline.mjs run end-to-end --branch <branch>`. On a push to
the main branch, and where either is missing, the end-to-end stage runs beside the
others as before.

To run one end-to-end test file on a pull request's environment without a pipeline run,
copy `.tropis/templates/one-test-caller.yml` to `.github/workflows/one-test.yml` and add
`pipeline/branch/deployed.sh`, which prints the full commit the environment runs, or
nothing when it has no environment; it receives what the other branch scripts receive.
GitHub offers a workflow started by hand only once its file is on the default branch, so
merge the caller first. Then run
`gh workflow run one-test.yml --ref <branch> -f file=<path>`, adding
`-f titles=<pattern>` to run only the tests whose titles match, or start it from the
Actions tab. The branch needs an open pull request that is not prose alone, since an
environment made without one would never be removed. The run deploys the environment
only when it is missing or runs another commit, then runs `end-to-end.sh` with
`TROPIS_TEST_FILE`, the file's path from the project root, and, when given,
`TROPIS_TEST_TITLES`, the pattern. Pass them to your test tool, as in
`npx playwright test "$TROPIS_TEST_FILE" --grep "$TROPIS_TEST_TITLES"`; a stage that reads
neither runs its whole suite. Nothing else runs: no other stage and no gate. The run
joins no concurrency group, so it never cancels a pull request's pending deploy; a stage
that takes the stage lock takes it here too, and the caller then grants what the lock
needs, as `pipeline.yml` does. It saves no cache and uploads nothing. Locally,
`node .tropis/scripts/pipeline.mjs run end-to-end --file <path>` runs the same selection.

A branch whose environment would be a permanent one is refused: `branch create`,
`branch deploy` and `branch remove` stop before running any script in
`pipeline/branch/`, so a pull request from a branch called `production` can neither
deploy over that environment nor remove it when it closes. List your permanent
environments in `pipeline/branch/permanent.txt`, one name per line; blank lines and
lines starting with `#` are ignored. The list is compared with the environment's
name, not the branch's, so `Production` is refused too. The file replaces the
default list of `production`, `staging` and `development`, so an empty file refuses
nothing.

`deploy.sh` may find no environment to deploy to: `create.sh` failed, or the pull
request was closed while the run was going and its environment was removed. It must
not create one there, because nothing would remove it; it should fail, saying to
close and reopen the pull request, which creates the environment again.

A release is two steps, which `/release` walks you through: deploy to staging, then
promote to production. To deploy to staging first, fill `pipeline/staging/` with
`reset.sh` and `deploy.sh`. `reset.sh` puts staging back on the version production
runs. It receives `TROPIS_PRODUCTION_TAG`, that version's tag, and
`TROPIS_PRODUCTION_DIR`, a temporary directory of that tag's files. Only a tag of the
form `vX.Y.Z`, such as `v1.4.0`, counts as a release; a tag such as `v1.5.0-rc.1` is not
one. The version is the highest release tag. With no such tag there is no release yet,
and `reset.sh` is not run. `deploy.sh` deploys the commit to staging. It receives
`TROPIS_STAGING_COMMIT`, that commit's full hash, and `TROPIS_BY_HAND`, the path of an
empty file. Append one line for each thing someone must upgrade or approve by hand; an
empty file means nothing. Copy `.tropis/templates/staging-caller.yml` to
`.github/workflows/staging.yml`; keep its `run-name`, which is how `/release` finds the
run it asked for. `/release` then prints the trigger that starts it. A project still
laid out as an earlier release had it is refused, with the command that fixes it.

Promoting is your own pipeline: Tropis does not ship it, because version files, tags
and production differ in every project. Before it tags, it runs
`node .tropis/scripts/pipeline.mjs promote check <commit> --staged <staged> --allow <notes file> --allow <each version file>`
(leave out `--staged` when `pipeline/staging/` is empty), which refuses a commit the main
branch does not hold, or one that changed anything but the notes and version files
since the commit staging was checked on. It then tags `<commit>`, pushes only the tag,
and deploys the tag to production; it never commits to the main branch. The workflow's
release section says the rest.

Three things the reset meets that nothing here handles for you. A stored-data schema
that may only grow: staging holds every attribute the main branch has had, production's
tag can lack some, and a platform may refuse a deploy that drops one, so deploy the
tag's code with the staged commit's schema. Submodules: `TROPIS_PRODUCTION_DIR` holds
the tag's files without them, and an old tag's `.gitmodules` may name an address the
runner cannot reach, so fetch each one over the staged commit's address at the commit
the tag pins. A new major version: a non-interactive deploy may need approving, and an
installed site may stay on the old major version until upgraded, so approve and upgrade
the staging install in the scripts, or append a line to `TROPIS_BY_HAND`.

On GitHub the host can refuse a pull request whose checks have not passed. Tropis ships
the settings in `.tropis/templates/main-branch-ruleset.json`: the main branch takes
changes only through a pull request, needs no approval, requires the check
`pipeline / gate` on a branch up to date with it, refuses force pushes and deletion, and
lets nobody bypass it. Apply it with
`gh api repos/<owner>/<name>/rulesets -X POST --input .tropis/templates/main-branch-ruleset.json`,
and turn on *Allow auto-merge* and *Automatically delete head branches* under Settings →
General → Pull Requests, and under *Allow squash merging* there set the default commit
message to *Pull request title and description*. If you renamed the job in `pipeline.yml`
or the gate, apply a copy with the check's name changed. The `host` step at the end of the pipeline's plan job fails every run until
the main branch requires a pull request and a check and auto-merge is not turned off, or
until `.tropis/project.json` says why not, as `"ungated": "<the reason>"` — a private
repository on GitHub's free plan cannot have rulesets, for one; the run summary then
carries the reason. Only rulesets are read: a classic branch protection rule does not
count. GitHub does not tell the pipeline whether auto-merge is allowed, so the step checks
it only where GitHub says, and turning it on stays your step. A release pipeline that
pushes to the main branch cannot run behind the gate, because nothing bypasses it; such
a project records why it is ungated for now.

Every job of the pipeline, the deploy to staging and the one-test run starts on
GitHub's `ubuntu-latest`. To run them on machines of your own, such as a computer that
is usually on or a small rented server, so that a private repository's jobs stop
counting against GitHub's billed minutes, register those machines as self-hosted
runners of the repository (Settings → Actions → Runners), then set the repository
variable `TROPIS_RUNS_ON` (Settings → Secrets and variables → Actions → Variables) to
the label every job should ask for, such as `self-hosted`, or to a JSON list of labels,
such as `["self-hosted", "linux"]`, or to a runner group, such as `{"group": "mine"}`.
Unset or empty, every job runs on `ubuntu-latest` as before. A public repository
ignores it, and the plan job warns: there a runner of your own would run the code of
any fork's pull request, and GitHub bills a public repository's minutes to nobody.

A runner of your own needs bash, git, curl and tar, which `actions/setup-node` uses to
install Node, and `gh`, which the plan job, the sweep and the stage lock call. Anything
your stage scripts use beyond what `pipeline/install.sh` installs must be on it too,
such as a browser's system libraries for end-to-end tests. When it is off, jobs wait
for it for up to a day: clear the variable, then cancel and re-run the waiting run, and
it runs on GitHub's machines. A variable changes without a pull request, which is why
the choice is a variable and not a line in `.github/workflows/pipeline.yml`: a pull
request putting the jobs back on GitHub's machines would itself wait for the runner
that is off.

Tropis ships the pipeline and replaces its copy on update. To own the pipeline,
copy `.github/workflows/tropis-pipeline.yml` to
`.github/workflows/project-pipeline.yml` and point
`.github/workflows/pipeline.yml` at that copy. Tropis keeps installing its own
file, and an update tells you when that file changed.

Commands you will type here: `/idea`, `/feature`, `/next`, `/refresh-board`,
`/refresh-readme`, `/dispatch`, `/sprint`, `/capture-learning`, `/refresh-model-tiers`.
