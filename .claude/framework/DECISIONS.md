# Framework decisions
<!-- layer: framework -->

Decisions about the framework itself — the ones that shaped what this blueprint
contains, kept so an adopting project can see what was weighed rather than only what
was concluded. Decisions about the application built on top live in the project's own
root `DECISIONS.md`.

**On identifiers.** These are `FW-NNN`, numbered per installation. The two projects this
blueprint was extracted from had both allocated `FW-001` and `FW-002` — to four
different decisions. Framework decision records fork the moment a project starts making
its own; they do not merge back. So **cite a decision by its title when writing about it
in another project**, never by its number, and continue the local sequence rather than
trying to keep it aligned with anyone else's.

---

## FW-001: Rules are injected per area, deduplicated per session

**Date:** 2026-07-26 · **Status:** Never in effect in Claude Code — see FW-008

**Decision:** Area-specific rules are injected by a pre-tool hook keyed on the target
path, and each rule file is emitted at most once per session.

**Rationale:** Loading every rule at session start spends context on areas the session
never touches. Injecting at the moment of action is deterministic — it does not depend
on the model choosing to load anything. Deduplication is required because the hook fires
on every Read, Edit, and Write; without it a session working in one area re-injects the
same rules on every file touch. Measured once at ~1900 lines of repeated context in a
single session.

**Consequences:** A rule needs both a file and a hook pattern; adding one without the
other means it never fires. `/capture-learning` enforces the pairing and
`guards/framework-integrity.test.js` fails if it is broken.

**Precondition:** the tool provides a pre-tool hook and passes a session identifier.
Where it does not, rules must be delivered some other way — see FW-003.

---

## FW-002: The agent instruction file stays thin

**Date:** 2026-07-26 · **Status:** Accepted

**Decision:** The entry file carries identity, gotchas, key constants, and a map of what
to load when. Architecture, feature inventory, and test strategy live in `docs/` and are
loaded on demand.

**Rationale:** Guidance current models do not need, and content discoverable from the
file structure, costs context on every session and narrows exploration. Gotchas — things
that are surprising and would otherwise be got wrong — are what earn the space.

**Consequences:** A reader must follow a pointer for depth. The load map must stay
accurate or the pointers dangle; the integrity guard checks that they resolve.

---

## FW-003: One rule file, many trigger paths

**Date:** 2026-06-10 · **Status:** Accepted

**Decision:** When a rule applies to several areas, write it once and give it every
relevant area. Never copy the text into each area's rule file.

**Rationale:** Duplicated rule content diverges silently — a correction to one copy does
not reach the others, and nothing fails when they disagree. One source with several
triggers keeps the rule consistent and makes one list the single place that governs
where it applies.

**Consequences:** The list of rule areas, not the rule's text, is where "which areas care
about this?" is answered. Adding a trigger is one line there and no change to the rule.
That list was the rule-injection hook's `case` ladder when this was written; since FW-008
it is the Cursor generator's glob table.

---

## FW-004: Specification and execution are separate sessions

**Date:** 2026-07-26 · **Status:** Accepted

**Decision:** The session that shapes a change and writes its plan does not execute it.
Execution is dispatched to a separate agent, which receives the plan and a kick-off
prompt and nothing else.

**Rationale:** An author cannot see the gaps in their own work. A plan that reads as
complete to the person holding all the context is the normal case, not the exception,
and the only reliable way to find what is missing is to hand it to someone who does not
have that context.

**Consequences:** Plans must be self-contained, which is a real cost — the evidence and
reasoning go in the plan rather than staying in the conversation. The failure mode this
prevents is worse: an executor that has to ask what something means has already lost the
independence the split exists to buy.

**The exception is the framework itself,** which by construction is written and reviewed
in one context. That asymmetry produced three defects in a day in one of the source
projects. The mitigation is the fresh-agent check in `framework/workflow.md` plus the
mechanical guard in `guards/`.

---

## FW-005: Independent of the project's technology, opinionated about its own

**Date:** 2026-08-12 · **Status:** Accepted

**Decision:** This framework is independent of the language, runtime, and toolchain of
the project it governs, and deliberately opinionated about the tools the framework layer
itself runs on: `git`, `bash`, `python3`, and `node`.

Those four are **developer-machine tools, not project dependencies**. They appear in no
project manifest, are imported by no project code, and constrain the project's language
not at all. That distinction is what the whole claim rests on.

**Rationale:** The binding was believed to be to JavaScript, because the guards ship as
test files for one JavaScript runner. They are not. **No guard here reads a line of the
adopting project's source** — every path the five of them resolve is under `.claude/`,
`docs/`, the entry file, or the hooks. They are text analysis over the
instruction layer, and the project's language is not a variable they can see. The one
guard that would read project source ships as a template rather than a guard, for exactly
this reason, and always will.

Nor is `node` a new kind of assumption. The rule-injection hook — then the central
mechanism of the whole framework, removed since (FW-008) — shelled out to `python3` to
parse its payload from the day the bootstrap guide was written, as have both commit-time
hooks. This framework has never been
runtime-independent. It was runtime-*unstated*, which is a different and worse condition,
because an adopter cannot plan around an assumption nobody wrote down.

**What this ships:**

- Prose, which binds to nothing and is the bulk of the value.
- Mechanisms in `bash`, `git`, and `python3`.
- Guards and commands as **working code on a required runtime**, not as descriptions of
  themselves. The one exception is rule delivery, whose requirement is stated separately
  because it depends on the agent tool rather than the runtime — see the amendment below.
- A **catalog schema** with one canonical interchange format, **YAML** — chosen because it
  preserves comments, which this framework uses load-bearingly, and because more than one
  language reads it natively. A project may hold its backlog in another representation
  provided it can produce the canonical one, so the reference tooling and the shared
  fixtures still apply.
- A **conformance fixture tree**: a deliberately broken project, shipped as inert data.
  Every shipped check must catch its own planted defect, so that passing one means
  something — a check nobody has seen fail is not evidence.

**What this refuses to ship:**

- **Rule content.** Refuted by this framework's own evidence: five rule files shared a
  filename across the two source installations and not one shared a sentence. Only the
  convention ports.
- **A test runner or package manifest of its own.** Conformance is proven at install time,
  in the project that will use the guards, where a runner already exists. A blueprint
  running its own suite would only prove its files work in the blueprint.
- **Anything that reads the adopting project's source.** This is the structural fact the
  claim rests on. A shipped guard that broke it would break the claim.

**Where things live:**

- `.claude/` is for **tool-specific delivery machinery** — the hooks, their settings, the
  rules, the slash commands. Those genuinely are one agent tool's mechanism.
- **Tool-neutral framework data goes neither there nor in the application's source tree.**
  The catalog lives at the repository root. It is read by tooling, read by the developer
  in every diff an agent makes to it, and belongs to neither the application nor any one
  vendor.

**What an adopter without `node` gets:** told, immediately and by a command rather than a
paragraph. `.framework/scripts/check-prerequisites.sh` reports what is missing and how to
install it, and exits non-zero until it is there. The tools are a precondition, not a preference.

**Amended 2026-08-16.** This originally promised written properties for every guard and
command, so a project could reimplement them in another language. That contradicted the
decision it sits in: if `node` is required, the reader who would reimplement has declined a
precondition, and writing nine descriptions to serve them is work for nobody. It also
created a second statement of what each guard does, alongside the guard — and this
framework's own evidence is that two copies of one statement drift silently.

**Requiring the tooling and shipping a check for it is strictly better than describing an
alternative to it**, because a check fails loudly and a paragraph does not.

**Amended 2026-10-07 — how the blueprint checks itself without a runner.**
`check-blueprint.sh` borrows a seeded project's installed dependencies, stages the
blueprint's committed content, and runs the conformance check with the shipped
instruction layer laid over the sample project. That proves the files work where they
will be used — installed, in a project — which is what the refusal above protects; it is
not a suite proving they work in the blueprint. Its first run found the clean baseline
already red, and pointers that resolved in the blueprint's own layout and nowhere an
installed project looks.

**Amended 2026-10-15 — the self-check brings its own tools.** It no longer borrows a
set-up project's: it installs the tools a set-up project gets, as the blueprint's
package template names them, into a folder of its own that git ignores, so it runs in
CI and on a fresh clone. The blueprint still has no package file of its own and no
runner of its own.

**One description survives, for a reason that is not about language.** Rule delivery
depends on what the *agent tool* can do — run a script before a file is read, match file
patterns, or neither — and no runtime settles that. `.claude/framework/rule-delivery.md` states
what delivery must achieve, separately from the script that achieves it here.

**Evidence standard.** This claim does **not** rest on a port. It rests on a structural
property of the artifact — no shipped guard reads project source — which is mechanically
checkable and will be checked. That is stronger evidence than the sample of two behind
the framework repository's portability notes (docs/history/PORTABILITY-NOTES.md),
because it is a property of the thing rather than an observation about two uses of it.

It rests on **no experience of an installation outside JavaScript**, and does not pretend
otherwise. The squash-merge and single-developer assumptions remain exactly as untested as
the portability notes already say.

**What would widen it:** a third installation in another language, testing three things
this cannot — whether the properties are complete enough to reimplement from, whether the
fixture tree actually catches a wrong reimplementation, and whether the canonical format
survives a project whose tooling prefers otherwise. Until one exists, there is no public
commitment.

**Consequences:** Five follow-on changes become writable — migrating a real installation's
backlog to the canonical format, canonising that format here afterwards, porting the
backlog command, stating every guard and command as a property, and building the fixture
tree. Anything added to this framework from now on is testable against this record: a new
guard that reads project source, or a new command that assumes a package manager, is
refused by the decision rather than by taste.

**Precondition:** the four tools above are on the developer's machine. Where `node` is
not, the reference implementations do not run and the properties plus fixtures are what
the adopter works from.

## FW-006: Operator and adopter pages close out narrowly

**Date:** 2026-08-16 · **Status:** Accepted. Its blueprint-README row is superseded by FW-025, which also narrows its operator-guide row to working with the framework

**Decision:** A plan owes a README edit only when it changes what that page
claims — commands named, start path, jobs, or streams. The project's operator
guide, `.framework/README.md` (what an operator of an adopting project is told),
and the blueprint README (what an adopter of the framework is told) are separate
closeout rows; the blueprint README is edited only by a plan that executes in the
blueprint repository. Most project work does not touch either page.

**Rejected:** a blanket “any harness, framework, or blueprint change → update
README” closeout row; pulling blueprint README edits into harness plans;
treating dedicated page-rewrite entries as a substitute for this closeout
(those entries still own large rewrites; closeout covers the forgot-the-page case).

**Consequences:** Specifying sessions that omit the matching README from the
File Structure table when claims change leave the page stale on purpose until
the table is fixed. Executors must not “helpfully” edit a README that the plan
forbade.

## FW-007: The rule hook works out the project root, and says how when git cannot

**Date:** 2026-09-09 · **Status:** Superseded — the rule hook was removed (FW-008). Kept
as history; its lasting point, resolve against the root and never the working directory,
is a bullet in `.claude/rules/harness-scripts.md`.

**Decision:** `inject-rules.sh` resolves the rule directory against the project
root, never against the working directory. It asks git first. Where git cannot
answer — the tool ran outside a repository, or before `git init` — it falls back
to the script's own location, two levels up from `.claude/scripts/`, rather than
to `pwd`.

**Rejected:** keeping a relative `RULES_DIR`, which is what shipped and is the
defect this records — every `[ -f ]` in `emit()` misses from any subdirectory,
`emit()` skips every rule, and the hook prints nothing while exiting 0.
Also rejected: refusing to guess and exiting with a message when git is silent.
A hook that fails loudly on a pre-`git init` seeded project would fire during
bootstrap, when the adopter has no way to interpret it and nothing has gone
wrong.

**Consequences:** The guess is a real one and is recorded here because it is a
guess: a `.claude/scripts/` moved elsewhere in the tree would resolve a wrong
root, silently. That is an acceptable trade against the alternative, because
the layout is fixed by the blueprint and an adopter who moves it has changed
more than this script. The failure this replaces was worse in kind — silent,
total, and identical in appearance to a hook with nothing to say.

---

## FW-008: Hooks speak only where nothing else does; the rule hook is removed

**Date:** 2026-10-12 · **Status:** Accepted. Its statement that Claude Code loads every
rule at session start is replaced by FW-009.

**Decision:** No hook delivers rules, and `inject-rules.sh` is not shipped. A hook speaks
only at a moment nothing else serves — writing a rule, decision record or framework
document, committing one, merging a plan — and replies through
`.framework/hooks/hook-reply.sh` with `hookSpecificOutput.additionalContext`, never a
permission key, and the same reply whichever tool runs it.

**Evidence:** Measured on 2026-10-09 in the project this framework came from. In Claude
Code (2.1.260, 2.1.289, 2.1.295) a hook's plain stdout reached no agent and the JSON reply
did. In Cursor 3.23.12, with real folders, plain stdout made it refuse the call ("returned
invalid JSON") and the same JSON reply reached the agent. The rule hook's output had never
reached an agent: Claude Code loads every `.claude/rules/*.md` at session start by itself,
which is how agents had their rules all along. Cursor attached no glob rule in any case
measured. The measurement table is in `.claude/rules/harness-scripts.md`;
`.framework/scripts/probe-hook-channels.sh` repeats it.

**Rejected:** making the rule hook heard — it would give Claude Code every rule twice.
Keeping it unwired — every project would still carry its list of areas as dead code
inside a framework file. Choosing a reply by detecting the tool — one reply works in both,
and the two hooks that did this said nothing at all in Cursor.

**Consequences:** FW-001's mechanism never worked in Claude Code, and its reason — not
paying for every rule in every session — is unmet: every Claude Code session carries every
rule from the start. `framework/rule-delivery.md` says so, and names what would meet it.
Where a project keeps the Cursor projection, the Cursor
generator's glob table is its only list of rule areas, and
`guards/framework-integrity.test.js` checks it. A project without it has no list of areas
at all, and needs none while Claude Code loads every rule file.

## FW-009: Rules load by area, through Claude Code's `paths:` header

**Date:** 2026-10-14 · **Status:** Accepted

**Decision:** Every shipped and project rule opens with a one-line `paths:` header holding
a JSON list of the files it governs. The header is the only list of rule areas: Claude
Code loads the rule when the agent first touches a matching file, the Cursor generator
turns it into globs, and `rule-areas.test.js` — shipped to every project — fails a rule
without one. The generator's glob table is removed.

**Evidence:** Measured in first-adopter on 2026-10-12, desktop Claude Code 2.1.295, on the
developer's Mac: a header-scoped rule loaded on a read or write of a matching file inside
the session's own folder and not at session start, and did not load for a file in another
checkout or behind a link. Confirmed in one repository on 2026-10-13, Claude Code 2.1.260:
no rule at start; the area's rules after reading a file in it. Recorded there as "Rules
load by area, through Claude Code's header and one hook across checkouts".

**No size limit.** first-adopter also caps rules at 9,500 characters and split its
`planning.md` to fit, because a hook carrying rules across its checkouts had its reply cut
above about 10,000 characters. One repository has no such hook, so neither the cap nor
the split is ported; a size check comes back only with a measurement of a limit in a
tool.

**Rejected:** every rule loaded at session start — FW-008's consequence, where every
session pays for every rule. A glob table beside the headers — two lists of areas that
can disagree.

**Consequences:** A session starts with no area rule. A header only works for files inside
the session's own folder, which is why it takes effect with FW-010. A project's areas live
in shipped rule files until `rule-areas-are-project-data`. Cursor is
`cursor-agents-receive-area-rules`'s. After `/compact` or `/clear` Claude Code attaches
a rule again on the next touch of its area, measured 2026-11-04
(`rules-return-after-compaction`), so the framework builds nothing to re-deliver rules
after compaction.

## FW-010: A project is set up inside its own repository

**Date:** 2026-10-14 · **Status:** Accepted

**Decision:** `set-up-project.sh` installs the framework into the project's `.claude/`,
`.framework/` and root, all committed. Every command runs from an entry point under
`.framework/`, and `.gitattributes` keeps the framework out of an exported copy. The
sibling harness, the overlay of links and the working-copy clone are removed with their
three scripts.

**Evidence:** first-adopter's two-repository layout, 2026-08-14 to 2026-10-13, needed a
measured workaround at every crossing: links that loaded nothing without a one-time
approval; `paths:` rules that loaded only inside the session's folder; a hook to carry
rules across; a personal setting that loaded rules twice in one direction. After its move
into one repository its checks, product suite and a fresh session all passed (first-adopter's
plan docs/superpowers/plans/2026-10-13-project-lives-in-one-repository.md, review record).
The agent frameworks surveyed in its spec all install into the project's repository.

**Rejected:** keeping the sidecar — the workarounds keep growing. A submodule for
`.framework/` — the developer chose copies with fingerprints on 2026-10-09
(`project-takes-a-framework-version`).

**Consequences:** Plans usually name one repository, and isolation makes one worktree,
which carries the rules and hooks because they are committed. A project with its own
`CLAUDE.md` moves it aside to set up. Taking a later version is
`project-takes-a-framework-version`'s.

## FW-011: A flush reaches the framework as pull requests

**Date:** 2026-10-15 · **Status:** Accepted

**Decision:** A flush submits one pull request per queue line, so each suggestion is
accepted or declined on its own. The path is the same for everyone: the maintainer
flushing from their own project is a contributor like any other, and the branch goes to
the framework repository when the submitter can push there, otherwise to their fork. The
operator decides line by line — flush, hold or decline — and the command waits for each
answer; classifying the line as a lesson or a capability and stating what the framework
already has are the agent's work, shown with the question. A capability arrives as a
shaped entry, a value and acceptance criteria written with the operator in the same
sitting; one the operator wants to flush but cannot shape now is held, marked as waiting
to be shaped, and never submitted as an idea. A lesson arrives as the edit it proposes:
the exact words, at a named place in the framework's rules or documents. The work happens
in a temporary clone of the framework's current main, never an existing clone; a fork
only receives the branch. A line leaves the project's queue when its pull request opens,
and the pull request is the record. A declined line leaves with its reason in the
project's flush plan; a held line stays, with a note of what it waits for. No GitHub
issue is filed. Without `gh` signed in, or with a framework address that is not a GitHub
repository, the command stops before drafting anything. The blueprint layer value is
retired.

**Amended 2026-10-19 — an entry, not a line.** A queue entry is one purpose and may hold
parts: indented lines whose changes deliver their value only together. The flush puts
each entry to the operator with all its parts and submits one pull request per entry,
carrying every part; a part is decided only with its entry. Changes that only share a
topic stay separate entries and separate pull requests; grouping those is the receiving
maintainer's (`maintainer-absorbs-contributions-in-groups`). Evidence: first-adopter's
queue grew to 64 lines that were 38 purposes (first-adopter `0e53c01`).

**Evidence:** first-adopter's 2026-10-14 flush raised two capabilities as blueprint-layer
entries in its own catalog, which nothing in the framework reads; they were moved by hand
(`8e80701`).

**Rejected:** writing entries directly into the framework repository — it works only for
its maintainer. One pull request per flush — accepting one suggestion means editing
someone's branch. A GitHub issue per capability — a second record of the same thing.
Tracking each pull request in the project's queue until decided — a declined lesson is
already applied in its project.

**Consequences:** A flush needs `gh` and a GitHub-hosted framework; there is no fallback
without them. Pull requests from forks get no CI until ci.yml also runs on `pull_request`.

**Amended 2026-11-01 — pull requests from forks run the pipeline.** `pipeline.yml` runs on
`pull_request`, so the consequence above no longer holds. A first-time contributor's run
waits for the maintainer's approval, a repository setting. `CONTRIBUTING.md` says which
is true, and `contributing-page.test.js` holds it to `pipeline.yml`.

## FW-012: A shipped rule's area is the project's data; only shipped rules are generated

**Date:** 2026-10-15 · **Status:** Accepted

**Decision:** The text of each shipped rule lives in `.framework/rules/<name>.md` with no
header. Its area is the project's own data, in `.claude/rule-areas.json` — an object keyed
by shipped rule name, each value a non-empty list of globs, shipped with the five default
areas. `.framework/scripts/generate-rules.mjs` (`npm --prefix .framework run rules`) writes each
shipped rule's Claude Code file in `.claude/rules/` and every rule's Cursor file in the
form measured to reach a Cursor agent. A project's own rules stay hand-written in
`.claude/rules/` with their own `paths:` header, and the generator never writes them.
Every generated file ends in a line holding the SHA-256 of what precedes it, and
`rules -- --check` lists any file that is missing, extra, stale or edited by hand; a guard
shipped to every project runs it. The areas file is JSON, because globs beginning with `*`
must be quoted in YAML. The generator refuses, writing nothing, an areas file that lacks a
shipped rule, names an unknown one or gives an empty list, a glob containing a comma, and a
project rule with a shipped rule's name or no header.

**Evidence:** A project that wanted a shipped rule to cover more of its tree had to edit
the header of a framework file (FW-009's consequences). Cursor attached an unquoted,
comma-separated `globs` line and attached nothing for the JSON array the old generator
wrote (docs/superpowers/specs/2026-10-15-cursor-area-rules-finding.md). The rule-tooling
survey (docs/superpowers/specs/2026-10-15-rule-tooling-finding.md) found the hash and the
check mode in ai-rulez and no tool that writes the measured Cursor form from per-project areas.

**Rejected:** generating every rule, own rules included — a hand-written rule would then
have a second home to edit, and its header is already its area. Leaving the header out of
the fingerprint — a changed area would then pass the check. Adopting a rule-sync tool — a
dependency, a configuration system and a second source of areas for a generator that is
about a hundred lines.

**Consequences:** A project changes a shipped rule's area in one file it owns and runs one
command. Existing projects keep the old layout until `project-takes-a-framework-version`.
A glob with a comma cannot be written. Whether a single-file glob and a glob beginning with
`*` attach in Cursor is measured in `docs/verification-log.md`.

## FW-013: A project adds to a shipped rule in its own file

**Date:** 2026-10-15 · **Status:** Accepted

**Decision:** A project adds clauses to a shipped rule in
`.claude/rule-additions/<name>.md`, plain text with no header, named after the shipped
rule. The area stays the shipped rule's, from `.claude/rule-areas.json`. For a shipped
rule with additions, the text handed to both renderers is the shipped text with trailing
whitespace removed, a blank line, the separator, a blank line, the additions trimmed at
both ends, and a newline. The separator says the text below is this project's addition,
that it wins where the two contradict, and that an agent following it tells the operator
which clause above it set aside and why. An additions file that is empty or only
whitespace counts as absent; with no additions the text is passed through untouched. The
generator writes nothing and exits 1 when an additions file is named for one of the
project's own rules, named for no rule at all, or begins with a header. Only `.md` files
in the folder are read. A project's own rules get no additions file. Additions to a
framework document go in the project's own `CLAUDE.md`; nothing else is built for them.

**Evidence:** A fresh Claude Code session given a shipped `tests` rule and a companion
beside it applied them as one list and, asked about a conflict, said it would follow the
project file because that file said so
(docs/superpowers/specs/2026-10-08-blueprint-update-model-finding.md, section 3). No
rule-sync tool joins a companion into the one file each tool loads: three of four write
it as a second rule or replace the shipped body
(docs/superpowers/specs/2026-10-15-rule-tooling-finding.md, N7). Claude Code 2.1.300
on dev-laptop (Darwin 25.2.0), Task 6 of this plan: no Marker sentence before
a tool; after reading a file in the tests area, both the shipped sentence and the
project's; asked to write a test, it used the project's suffix and said it had set the
shipped one aside because the addition wins. It did not quote the separator's heading.
Cursor 3.24.12 on the same machine, Task 7 of this plan: no Marker sentence before a
tool; after reading a file in the tests area, both marker sentences; asked to write a
test, it used the project's suffix and said the addition wins where the two disagree.
It did not quote the separator's heading.

**Rejected:** a companion beside the rule in `.claude/rules/` — Claude Code would load
that file by itself, and Cursor and every surveyed tool would write it as a second rule.
Companions for framework documents imported from `CLAUDE.md` — the project's `CLAUDE.md`
already holds them, and an `@` import is not expanded by every tool. The shipped rule
winning — a project with a real reason to differ would edit the shipped file again.
Detecting conflicts mechanically — not possible.

**Consequences:** A project can quietly override a framework lesson, and the separator
makes the agent say so when it does. A rule with no additions file is written byte for
byte as before.

## FW-014: A project takes a new framework version with one command

**Date:** 2026-10-15 · **Status:** Accepted

**Decision:** `.framework/installed.json` records the version a project holds and a
fingerprint of each shipped file. Paths are relative to the project root, sorted, with
two-space indent and a final newline. Setup writes the record last; the take command
rewrites it after an update. A fingerprint is the SHA-256 of the file's UTF-8 text
after the inner lines between a block's markers are removed. The marker lines stay,
so filling in a project-owned block never changes the fingerprint.

Shipped files are every file under `.framework/`, `.claude/framework/` and
`.claude/commands/`, except `.framework/node_modules/`, `.framework/package-lock.json`,
the record itself and `.framework/README.md` — the project's operator guide. Generated
files under `.claude/rules/` and `.cursor/rules/` are regenerated and never compared.
`.claude/settings.json` is merged. `.gitignore`, `.gitattributes` and
`.claude/rule-areas.json` are adjusted, not fingerprinted. The entry files, the
backlog and the verification log are the project's and are never touched.

Settings are merged, and the file never gets a `<path>.new`. Shipped hooks — a hook
whose command contains `.framework/hooks/` — are removed from the project, and the new
version's hooks are appended after the project's own hooks in the matching group, so
the project's hooks run first. Every key other than hooks is left as the project had
it. The shipped comment is never copied in.

Nothing is written until the refusals have been checked. The command refuses when the
Tropis checkout is not exactly at a release tag, when the project root is not a git
repository root, when the project has uncommitted changes, when it has no
`.claude/rule-areas.json` — set up before rule areas were project data; that move is
not built yet — when there is no record and no `--from`, when the target is not newer
than the version held, and when the target is breaking and `--accept-breaking` was not
given.

Versions compare as major, minor and patch. A held version with a suffix after its
numbers counts as later than those numbers and earlier than the next release: taking
the numbered version over it is refused, and taking the next release is allowed. A
held version that does not parse is treated as no record, and `--from` must parse.
Below 1.0 a release is breaking when its major is above 0 or its minor is higher than
the held minor. From 1.0 it is breaking when its major is higher.

For each path in the baseline or the new version, the action is one of replace, leave,
`<path>.new`, delete or keep. An unchanged shipped file is replaced, carrying
project-owned blocks. A file the project changed and the new version left alone is
left. A file both changed is left, and the new text is written to `<path>.new`. A file
only the new version has is written, or written to `<path>.new` when the project
already has something at that path. A file the new version no longer ships is deleted
when the project had not changed it, and kept when it had. A shipped file the project
removed is left absent, whether or not the new version still ships it.

**Amended 2026-10-19 — a missing file is never left out in silence.** With a record, a
shipped file the project lacks was removed by it: it stays absent, and the take lists it
as removed by the project whether or not the new version changed it. Before, a file the
new version left unchanged was left out with no message. With `--from` there is no
record, and the baseline lists what that version ships rather than what the project was
given, so a shipped file the project lacks is written and listed as added. Evidence:
first-adopter's first take ran with `--from`, installed nothing for twelve files it kept
elsewhere, and stopped half-written when the rule generator could not import one
(first-adopter docs/superpowers/specs/2026-10-17-this-project-takes-tropis-design.md).

**Evidence:** The update-model finding's spike worked the take step through once by
hand and compared a copy-and-lock with a submodule
(docs/superpowers/specs/2026-10-08-blueprint-update-model-finding.md, sections 4 and
5). The shaping notes on the catalog entry project-takes-a-framework-version, dated
2026-10-15, record the same choices: compare a project set up before fingerprints
existed with the version it holds, keep git as the backup, merge settings because
every project changes that file on day one, run from a Tropis checkout until the
package install, treat breaking as a version-number test, and leave project-owned
blocks out of the fingerprint.

**Rejected:** A backup folder — git is the backup. Plain `.new` for settings — every
project changes the file on day one. A submodule — the 2026-10-09 decision
(docs/superpowers/specs/2026-10-09-framework-updates-like-a-dependency-design.md).

**Consequences:** A project's edit to a framework file keeps the suite red until it is
moved or merged. Updating needs a Tropis clone until the package install exists
(`framework-installs-as-a-package`). The move to `.tropis/` is a later plan.

## FW-015: The framework folder is `.tropis/`, and an earlier install moves there

**Date:** 2026-10-16 · **Status:** Accepted; its migration superseded by FW-033

**Decision:** Decisions 1 and 3–7 of
docs/superpowers/plans/2026-10-16-framework-moves-to-tropis.md. A project set up from
this release holds the framework in `.tropis/`, and setup refuses a project that still
has `.framework/`. `take-version` recognises the current layout, an areas-layout install
still in `.framework/`, and a `v0.1.0` install, and refuses a project that has both
folders or neither. After every refusal it renames `.framework/` to `.tropis/` before
any other write, rewrites the settings, ignore lines and area globs that name the old
folder, and for a `v0.1.0` install builds the areas file from the rule headers, keeps
edited rule text for the operator, and deletes the shipped rule files so the generator
can rewrite them.

**Evidence:** The name decision in `blueprint-tool-agnostic-name` left the folder for
the entry that renames it (`feature-catalog.yaml`, the comment of 2026-10-15, and the
criterion that the folder keeps its name). This repository's `v0.1.0` install is that
folder: `.framework/`, rule text in `.claude/rules/`, and no areas file.

**Rejected:** A separate migration command, since one command is what an operator
learns. Keeping `.framework/` as an alias, since two folders mean two places for every
path.

**Consequences:** The release is breaking, and the entry files are listed rather than
rewritten.

## FW-016: A project is told whether a release is safe before it takes it

**Date:** 2026-10-16 · **Status:** Accepted

**Decision:** The check runs from a Tropis checkout beside the take command, and it
takes the release in a scratch clone by calling that command's own code, so the two
cannot disagree about which files the project changed. The project's checks then run
in the clone. Where the take would leave a `<path>.new`, the clone's installed-file
record is pointed at the file in place for the duration of those checks, and the
report says the project's version of that file was what ran. The verdict is not now
when the take, the install, or the checks fail; safe with these steps when the take
would leave a decision, a setting no longer fits, or the release is breaking; and
safe otherwise. Routine take steps — install, run the checks, commit — are not steps
in the verdict.

**Rejected:** A second classifier that predicts what the take would do, because two
copies of one judgment drift. Running the checks in the project itself, because that
writes to the project. Counting a `.new` as a failing check, because every project
that changed a file would read not now.

**Consequences:** The check costs a full take plus a test run. A release that changes
the package file needs the network to check.

## FW-017: The backlog board is a local page, and bands stay the project's

**Date:** 2026-10-16 · **Status:** Accepted

**Decision:** The board is one HTML page the build writes at docs/backlog-board/index.html.
It prints that path and tells the reader to open it in a browser. Nothing publishes it.
`/refresh-board` leaves publishing as one project-owned block, empty as shipped apart
from a comment saying what the block is for. The bands file is the project's: setup
copies a header-only template to docs/backlog-board/bands.yaml, and taking a release
never writes under docs/, so an update does not replace a project's verdicts. `/next`
reads those bands when the file has rows and suggests by them — highest band first,
an arc already under way first within a band, D and E listed and never suggested. With
no bands file, or a header and no rows, `/next` prints what it printed before bands
existed. Amended by FW-034: four bands, C and D listed and never suggested. Amended by
FW-042: without bands it prints a product and a framework stream. Amended by FW-081: CI
also publishes the page to a branch. Amended by FW-085.

**Rejected:** Publishing to a hosted page, which works in one agent tool, and whose
address belongs to one project. Bands inside the catalog, a judgment beside facts,
rewritten by every promotion. Counting no bands as all-E, which would make `/next`
suggest nothing in every project that has not banded.

**Consequences:** A project that takes this release has no bands file until it copies
.tropis/templates/backlog-bands.yaml to docs/backlog-board/bands.yaml. The page loads
its fonts from Google Fonts, so offline it falls back to system fonts.

## FW-018: A project's model picks are its own data

**Date:** 2026-10-19 · **Status:** Accepted

**Decision:** The framework ships the tier definitions, the rule for which models may be
listed, and `/refresh-model-tiers`, and no picks. `/refresh-model-tiers` writes a
project's picks to `docs/model-picks.md`, outside the fingerprinted roots, and
`/dispatch` reads the picks and their `Last verified` date from there. A project with no
picks file is told by `/dispatch` to run `/refresh-model-tiers`.

**Evidence:** The picks shipped inside `.claude/framework/model-tiers.md`, which is
fingerprinted and has no project-owned block, so refreshing them turned the
installed-files check red, the next update wrote its own snapshot beside them, and every
project dispatched with the framework's picks as of its last release. Raised by
first-adopter and taken in from its flush of 2026-10-19 (`tier-picks-are-project-data`).

**Rejected:** A starter roster beside the definitions — it is stale on the day it is
copied, and dispatch already prints a prompt without one. A project-owned block inside
`model-tiers.md` — the picks are most of what changes in that file, and their date would
still sit in a file the framework replaces.

**Consequences:** A project taking this release names no models when it dispatches until
it runs `/refresh-model-tiers`. One that had refreshed `model-tiers.md` itself moves its
pick table, date and notes to `docs/model-picks.md` and takes the new file.

## FW-019: The maintainer takes in a flush a group at a time, one commit per contribution

**Date:** 2026-10-19 · **Status:** Accepted

**Decision:** The framework repository's own command, `/absorb-flush`, lists a flush's
pull requests, proposes groups by the file each changes most, and builds each group
the maintainer decides as one pull request. That pull request keeps one commit per
accepted contribution — the contributor's commit with its author, date and message,
and a line naming the original pull request and what changed in absorbing it — and
lands by rebase. Each original is closed with the commit on main that carries it,
once that commit has landed. The command lives in this repository only and is not
shipped: only the framework receives flushes.

**Evidence:** absorbing first-adopter's 38 pull requests by hand took about six and a
half hours, and most of the rework was in mechanical steps
(docs/superpowers/specs/2026-10-19-absorbing-a-flush-finding.md).

**Rejected:** one squash per group, which carries many unrelated lessons under one
message and cannot revert one alone. One merge per contribution, which is the review
load this exists to cut. A line-union merge for the catalog, which dropped fields
while the self-check stayed green.

**Consequences:** `main` carries commits authored by contributors and not squashed;
the squash rule in the workflow names this exception. A flushed pull request with more
than one commit is put to the maintainer rather than absorbed.

## FW-020: A worktree's setup is the project's own list

**Date:** 2026-10-19 · **Status:** Accepted

**Decision:** The prompt `/dispatch` prints shows, for each worktree a plan creates, the
commands in that checkout's `.claude/worktree-setup.txt`, in order, in place of the
framework's install line. A checkout without the file gets `npm --prefix .tropis ci`, as
before. The file is the project's: one command per line, `#` for a comment, and nothing
the framework ships writes or fingerprints it.

**Evidence:** first-adopter needs a submodule, its own install and a second tools package
before its suite runs. An executor that followed the fixed install line ran the parent
checkout's test binary against a worktree that was never set up (first-adopter `225e2f4`).

**Rejected:** A fenced block under a heading in the project's `CLAUDE.md` — a heading is
prose a project rewrites, and setup writes `CLAUDE.md` and `AGENTS.md` as two copies.
Adding the project's steps after the framework's install — the order would not be the
project's, and a project that installs differently could not drop it.

**Consequences:** A project whose worktrees need more than the framework's install writes
the file once, its install line included.

## FW-021: The framework takes no position on tool attribution in commits

**Date:** 2026-10-17 · **Status:** Accepted

**Decision:** No shipped document tells an agent to strip, avoid or check for a
co-author, "generated with" or "made with" line in a commit or pull request. Whether a
project credits the agent tool that wrote a change is the project's choice. A project
that wants those lines gone says so in its own `CLAUDE.md`, where a project's additions
to a framework document go.

**Rejected:** Keeping stripping as the shipped default, which imposed one maintainer's
preference on every adopter and set agents against the tools they run in. A
project-owned block in the commit format for the choice, a slot for a one-line
preference that `CLAUDE.md` already holds.

**Consequences:** A project that took an earlier release and relied on the shipped rule
keeps attribution lines in its commits from this release on, unless it adds the rule to
its own `CLAUDE.md`. The advice to pass the squash-merge subject and body explicitly
stays, for its other reason.

## FW-022: A finding the normal flow would handle does not become an entry

**Date:** 2026-10-20 · **Status:** Accepted

**Decision:** The catalog rule names two kinds of finding that do not become backlog
entries — an improvement the next agent in that area would make on the spot, and a bug
of little or no impact that the normal flow would catch and neutralise — and dropping
one, with a one-line reason, is a complete answer wherever a finding is routed. A bug
that fails silently is always an entry.

**Evidence:** In the five days to 2026-10-20 this repository's backlog gained 49
entries and shipped 21. One review filed two ideas for one shipped entry, and both were
dropped the same day (`efeabf6`).

**Rejected:** A size or effort threshold — a small silent bug is the most important kind
to log, and size says nothing about whether the flow catches it. Asking the developer
about each finding — it moves the backlog's growth into the conversation instead of
stopping it. Stating the test in each place that routes a finding — four copies drift;
each place points at the one in the catalog rule.

**Consequences:** Reviews, handovers and fresh-agent checks drop more findings, each with
a reason where it was reported. A dropped finding that turns out to matter is found
again by the flow that was trusted to catch it, and then becomes an entry.

## FW-023: A project updates with one command, on its own branch

**Date:** 2026-10-20 · **Status:** Accepted

**Decision:** A project records where its framework came from, and `/update` fetches the
next release from there, checks it, and takes it on a new branch `update/<version>` — or
leaves the project untouched. The command does every by-hand step the notes do not mark
optional, and asks when a step needs the user; optional steps are only printed.

**Evidence:** The developer asked on 2026-10-20 for one slash command that either leaves
the project ready to use the new version or does not go through when it is not safe. The
0.4.0 notes, and this repository's own takes, needed four steps done by hand around
`take-version.mjs`: clone Tropis, check out the tag, run the check and the take from
that checkout, then read the notes.

**Rejected:** Leaving the result uncommitted on the current branch — that breaks the
branch rule when the current branch is `main`, and aborting means discarding files.
Committing on the current branch — that lands framework changes on `main`. A shallow
clone — `take-version.mjs` needs the tag and may need history. A machine-readable
migration file per release — a second copy of what the notes already say.

**Consequences:** Release notes are now read by a command as well as a person, so the
`After updating` heading and the numbered bold leads are a format. A step a project may
skip starts with `Optional:` inside its bold lead.

**Amended 2026-11-05 — the section is found by what it is.** The notes renamed the
heading to *What to do by hand* in 0.7.2, and the helper, which matched the words
`After updating`, read no step from any release after, 0.8.0's required steps included,
with nothing saying any were missed. It now reads every `###` heading that names steps
to do by hand, reports each version whose notes ask for something by hand that it read
no step from, and a guard reads Tropis's own notes, so a reworded heading fails the
self-check. The numbered bold leads, and `Optional:` inside them, remain the format;
the heading's words do not.

## FW-024: The self-check runs the guards that check the framework repository

**Date:** 2026-10-20 · **Status:** Accepted

**Decision:** The guards that check this repository's own pages run in
`check-blueprint.sh` on HEAD as staged, from an explicit list. A skip there is a failure,
and each listed guard is shown to fail on a planted defect, as every conformance case is.
Any guard that calls the repository test `isBlueprintTree` and is missing from the list is
named as unlisted.

**Evidence:** Until 2026-10-20 those guards ran nowhere: the conformance run builds a
project-shaped tree, where they skip and pass, and CI runs only the self-check. A
rewrite of one was green while untested.

**Rejected:** Composing the framework's layout into the conformance tree — that tree is
a set-up project by design, and every other guard reads it as one. Choosing the guards
by searching for a function name alone — renaming it would run every guard, or none,
against the wrong tree.

**Consequences:** A new guard that checks this repository is added to the list and given
a planted defect. One that recognises the repository some other way than `isBlueprintTree`
is not caught as unlisted, so it should use that test.

## FW-025: A product's README is refreshed as a whole page, at a level the project chooses

**Date:** 2026-10-20 · **Status:** Accepted. The fact check its Consequences anticipate was dropped: see FW-026

**Decision:** A project may own its README skeleton; otherwise it uses the one Tropis
ships, and updates never write the project's copy. The project records one of three
levels — Tropis writes the page, Tropis only reports, or Tropis stays out — in a
settings file it owns. `/refresh-readme` rewrites out-of-date sections whole and
commits only when the developer says yes. A plan no longer patches the product's README.

**Evidence:** The two abandoned plans of 2026-10-20 (PR fcapurso/tropis#110): per-plan
patching accrues, and a check at dispatch misses work built without it.

**Rejected:** a closeout row per plan; a check at dispatch; markers in the README for
fixed text (the skeleton holds it).

**Consequences:** the fact check, the nudge and the `/release` step follow in their own
plans. The operator-guide row is narrowed to what someone developing the project is told
about working with the framework, so it no longer catches a project's own developer
commands. The README may go directly to main, in the workflow's Branching list and in
the commit hook, because it cannot change how an agent behaves. One exception to plans
not patching the README: a plan that removes or renames a command, file or link the
README names corrects that reference, and adds nothing else — so a check that the README
names only what exists can always be met. A plan that changes a behaviour the README
describes still leaves the page behind until the next refresh; the nudge and the refresh
are what catch that.

## FW-026: A README is not checked mechanically between refreshes

**Date:** 2026-10-21 · **Status:** Accepted

**Decision:** The README is kept honest between releases by the doc-closeout step at
merge (a change correcting what it made wrong, adding nothing), the nudge in `/next`
and the board, and the whole-page refresh in `/release`; no check in a project's suite.

**Evidence:** PR fcapurso/tropis#115 (closed): a check that a README names only what
exists raised false alarms on web routes, MIME types, branch and package names,
footnotes and protocol-relative images, or lost its rules one by one until only
broken links were left.

**Rejected:** That check, by the developer; a warning-only version of it (it adds a
parser to every project for broken links the refresh finds anyway).

**Consequences:** This repository's README check keeps only what a refresh guarantees;
nothing in a set-up project's suite reads its README.

## FW-027: Model picks rest only on figures that can be compared

**Date:** 2026-10-21 · **Status:** Accepted; its exclusion of cost now covers placement only (FW-057), and Large is placed by FW-067.

**Decision:** `/refresh-model-tiers` ranks one model above another only on scores that
share the benchmark and its version, the harness, the effort setting, and a period in
which the benchmark did not change, each taken from its primary source. The supported
tools' own benchmarks count as evidence, with a tool's score for its own model marked
self-published. Cost is left out: each model sits in the highest tier its evidence
supports, and a lower row names only models that reach no higher. Tokens per task from a
shared board are recorded beside the picks for the dispatcher, and no placement rests on
them.

**Evidence:** The first pass in this repository (`d2add2e`) ranked Grok 4.7 below
Composer 2.5 on Coding Agent Index scores taken four months apart across a change to
that index, used a press figure the evaluator's own article contradicts, and passed over
CursorBench 4.0, the one board scoring both, as vendor marketing; there Grok scored
46.3% and Composer 27.7%. Neither Cursor nor Anthropic publishes how fast each model
uses up a plan's limits, so a per-token price compares nothing across the two tools.

**Rejected:** Excluding a tool's own benchmark as vendor marketing (a tool that sells
every vendor's models is no model's vendor, and its board is often the only shared one);
keeping prices as indicative (they hide a model that spends many tokens, and say
nothing about subscription limits); listing cheap models again in lower rows (a cost
choice, which is now the dispatcher's); dropping token usage along with prices (it is the
half of cost that can be compared, when it comes from one board).

**Consequences:** A picks file has no price column, and a placement with no shared board
behind it is marked unconfirmed. A project's existing picks file keeps working until its
next refresh.

## FW-028: Every project runs one pipeline, its stages filled by the project

**Date:** 2026-10-25 · **Status:** Accepted

**Decision:** Every set-up project runs one pipeline whose stages are framework,
sanity, unit, integration, end-to-end, and deploy, in that order. The project fills
a stage with pipeline/<stage>.sh and lists its prose in pipeline/prose.txt; a stage
it has not filled is empty and passes, and a deploy runs only when every earlier
stage passed or was empty, never from a pull request. On GitHub each stage is its
own job in a workflow Tropis installs and replaces on update, and a project that
owns the pipeline keeps a copy its caller points at instead.

**Evidence:** first-adopter's review of 2026-10-22. It had two workflows, and its
deploy waited for only one. Its auto-merge merged with checks pending. The design
is that checkout's docs/superpowers/specs/2026-10-22-pipeline-and-environments-design.md,
sections The pipeline and Delivery: Tropis first.

**Rejected:** Conditions written in the workflow file (they cannot be tested); a
project-owned block inside Tropis's workflow (Tropis's files and the project's
never share a file); sweeping all of .github/workflows/ into the shipped roots
(that would claim the project's own workflows); calling a reusable workflow from
Tropis's repository (it is private, and a project pins a release, not a branch).

**Consequences:** Tropis's pipeline files are installed in every project, including
those hosted elsewhere, where they are inert. Changing the stage order or the gate
is breaking.

**Amended 2026-11-01** — a stage may also be skipped because the same code already passed; FW-048.
**Amended 2026-11-07** — a pull request's own environment may receive a deploy before every stage has passed; FW-074.
**Amended 2026-11-15** — the host's gate is asked inside the plan job, and a closing run starts one job; FW-078.

## FW-029: A branch's environment is named from the branch and lives as long as its pull request

**Date:** 2026-10-25 · **Status:** Accepted

**Decision:** A project may fill pipeline/branch/ with create.sh, deploy.sh and
remove.sh; the slot is filled only when all three exist, and each script receives
TROPIS_ENVIRONMENT and TROPIS_BRANCH. The environment's name is derived from the
branch — lowercased, with punctuation collapsed to hyphens, a letter prefix when
it would not start with a letter, and a hash of the original name past 24
characters — and a collision with another branch's name fails the command. On
GitHub, opening or reopening a pull request creates that environment, a green
pull request deploys to it, and closing the pull request removes it, while a
push to main still deploys the shared environment; at most one of those jobs
runs per environment, a newer pending job replaces an older pending one, and a
running job is never cancelled.

**Evidence:** The first-adopter design and its Forge spike of 2026-10-22, which
created, deployed, installed, uninstalled and deleted an environment from CI.

**Rejected:** A name chosen at creation and stored somewhere, because it cannot
be worked out by hand. Creating the environment on the first green push, because
an opened pull request would have nothing to try until its stages passed. An
environment per branch without a pull request, because a pushed branch would
cost an environment nobody asked for.

**Consequences:** A project's existing pipeline.yml needs closed added by hand
to remove environments. The gate decides as before unless the slot is filled.

**Amended 2026-11-15** — a prose pull request gets no environment, and one that gains code gets it on that push; FW-079.

## FW-030: A release is rehearsed on a candidate, and the tag sits one commit above it

**Date:** 2026-10-26 · **Status:** Accepted

**Decision:** A project fills pipeline/candidate/ with reset.sh and deploy.sh,
both or neither, and a rehearsal resets the pre-production environment to the
highest v* tag before deploying the candidate and listing what must be done by
hand. On GitHub the candidate is a separate called workflow, started by hand
for one commit, which runs every stage on that commit and then the rehearsal;
the framework checks accept a ref so that commit is what they check out. The
release tags a commit one above the candidate, whose code is the candidate's,
and a project that leaves the slot empty releases from the main branch as
before.

**Evidence:** The first-adopter design of 2026-10-22,
docs/superpowers/specs/2026-10-22-pipeline-and-environments-design.md, section
*Staging as the release candidate*, where the developer decided that production
ships exactly the commit the pre-production environment was checked on, never
the main branch as it stands. Its release built from main, tagged and deployed
in one run.

**Rejected:** Tagging the candidate itself, because the tagged commit must
carry the promoted notes and the version, which are set only once the candidate
passed. Writing the check's outcome into the notes on the main branch, because
the candidate's commit is fixed before the check, so the line could only reach
the release by taking the main branch's notes, which carry changes merged
since. A gate in the candidate workflow, because it runs every stage and skips
none. Tropis shipping the release step, because version files, tags and
production differ per project; Tropis states what the step must do.

**Consequences:** A project rehearsing a candidate must change its release
pipeline to take a commit. /release runs twice for such a release. A project
that leaves the slot empty releases as before.

**Amended 2026-10-27 — only a vX.Y.Z tag counts.** The rehearsal resets to the highest
tag of the form `vX.Y.Z`, and `/release` counts from the last one, not from any `v*` tag.
`git tag --sort=-v:refname` ranks `v1.1.0-rc.1` above `v1.0.0` and `v1.0.0-rc.1` above
`v1.0.0`, so a project tagging pre-releases had its pre-production environment reset to
a version production never ran. A tag of any other form may mark anything a project
likes; a project-owned pattern was rejected as a setting no project had asked for.

**Amended 2026-11-01 — renamed, and the tag moved.** The release's first step is now
called deploy to staging, and its last step promote to production: the slot
pipeline/candidate/ is pipeline/staging/, the commands candidate slot and candidate
rehearse are staging slot and staging deploy, the variable TROPIS_CANDIDATE is
TROPIS_STAGING_COMMIT, the workflow tropis-candidate.yml is tropis-staging.yml and its
caller candidate.yml is staging.yml, the summary heading Release candidate is Deploy to
staging, the notes line Checked on the release candidate is Checked on staging, the
check's change line release candidate at is staging deploy at, and the pre-production
environment is staging. The tag no longer sits one commit above the candidate, made by
the release pipeline: it sits on the promotion commit the main branch already holds,
which /release's pull request put there, per FW-044. The text above is kept as it was
decided.

## FW-031: A project's entry instructions live in AGENTS.md, and CLAUDE.md points at it

**Date:** 2026-10-27 · **Status:** Accepted

**Context:** Setup wrote the entry template into both `CLAUDE.md` and `AGENTS.md`, and
`/bootstrap` filled both. Nothing kept them together. In this repository a sentence went
into `CLAUDE.md` only, and the copy Cursor reads went stale with no sign of it.

**Decision:** `AGENTS.md` holds the entry instructions. `CLAUDE.md` is the single line
`@AGENTS.md`, and the project's checks fail on anything else. An update turns an
identical pair into that shape. Where the two differ it changes neither, and names the
lines for the developer to merge. Where an earlier entry says a project's own
`CLAUDE.md`, read `AGENTS.md`.

**Evidence:** Claude Code expands `@` imports, including one inside an imported file, so
a session still receives the workflow `AGENTS.md` imports (measured in the plan
docs/superpowers/plans/2026-10-27-entry-instructions-live-in-one-file.md). Cursor does
not expand them, so the content cannot live behind an import Cursor would have to follow.

**Rejected:** A symlink from `CLAUDE.md` to `AGENTS.md` — unreliable on Windows
checkouts. Merging a differing pair during the update — which lines win is the
developer's call.

**Consequences:** A project edits one file. A project whose pair differed has a failing
check after the update until it merges them.

---

## FW-032: A project declares itself public in .claude/project.json, and a hook of its own speaks at commit and push

**Date:** 2026-10-28 · **Status:** Accepted

**Context:** In a public repository, what is pushed is readable by anyone and stays in
its history. A guard can refuse the names it was given, and only a reader of the diff
catches the next one. Exposure happens at push, not at release, so a check that waits
for `/release` comes after the fact.

**Decision:** A project is public when `.claude/project.json`, which the project owns,
holds `{ "public": true }`. Absent, unreadable, or anything but `true` means not
public. Setup does not write it; `/bootstrap` asks beside where the repository is hosted
and writes it on yes, and a project that goes public later writes the same file. An
update keeps it. In a public project `public-exposure-check.sh`, a hook of its own wired
once under the Bash matcher with no `if`, matches `git commit` and `git push` at command
position and tells the agent what to read for private material, and to ask the
developer before going on if it finds any. It never blocks. A review record's *Found*
opens with a `Public exposure:` line, and `/release` lists findings in the window before
drafting.

**Rejected:** A key in `docs/readme/readme.yaml` — that file is the README's settings.
Detecting visibility with `gh repo view` — a network call on every commit, and GitHub
only. Adding the reminder to `framework-commit-check.sh` — that hook is about which
branch a change belongs on, has a project-owned block, and would need a push trigger it
has no use for; one concern per hook keeps each silent where it does not apply.

**Consequences:** A project that is not public is told nothing new. A public project's
agent reads the outgoing diff at every commit and push; the hook asks for a reading, so
what it catches depends on the reader, and the review record and `/release` are the
second and third readings.

---

## FW-033: A project in `.framework/` is set up afresh, not moved

**Date:** 2026-10-28 · **Status:** Accepted

**Decision:** `take-version` and setup refuse a project holding `.framework/`, and the
migration FW-015 described is removed.

**Evidence:** The public repository cannot carry the `v0.1.0` tag its tests needed (the
Why of the plan dated 2026-10-28 whose slug is the-self-check-needs-no-private-tag), and
no adopting project is on that layout.

**Rejected:** A fixture built from the `v0.1.0` tree, since that tree holds private
material. Skipping the tests when the tag is absent, since the public pipeline would
then check less than it claims.

**Consequences:** A project still in `.framework/` must set up again.

---

## FW-034: The backlog is ranked by value over effort inside four bands

**Date:** 2026-10-30 · **Status:** Accepted. Its sentence on shelved entries is superseded by FW-038

**Decision:** There are four bands, each with a written meaning: A do now (high value,
and urgent or blocking other work), B do next (worth doing, no deadline), C decide first
(an open question only the developer can answer stands in the way), D leave it (nothing
to do until something happens). Inside a band an entry is ranked by value divided by
effort, each scored 1 to 5 in the bands file with a one-line reason; an entry missing
either score comes last. `/next` suggests only from A and B, lists C marked as needing a
decision and D, and names a waiting entry that would outrank the suggestion. Shipped,
replaced and shelved entries are out of the bands and listed in a collapsed section at the
bottom of the board. An entry waiting on another is banded on its own value, as though
what it waits on were done, and the board marks the wait.

**Rejected:** One ranked list across all bands, where a cheap low-value entry would climb
above urgent work. Keeping a cheap-win band, since the effort score already says it. A
conversion step for an existing bands file: the missing scores flag every old row, and the
refresh re-judges each one.

**Consequences:** A project's first refresh after taking this release re-judges every row.
Until then an old C row reads as decide first, an old D row as leave it, and an old E row
as unbanded, which counts as D; none of them is suggested.

---

## FW-035: Grooming is a mode of `/refresh-board`, on every refresh for what moved and in full on request

**Date:** 2026-10-30 · **Status:** Accepted

**Decision:** `/refresh-board` proposes four kinds of finding about the backlog: two
entries describing the same work (merge), two that cannot both be done as written
(conflict), entries better done together (bundle) and an entry already done or no longer
true (close). On every refresh it compares the entries it banded, re-banded or re-scored
against all other open entries; `/refresh-board groom` compares every open entry against
every other. It applies nothing without the developer's yes, and changes the catalog only
through `/feature`. Rows sharing a `bundle` name in the bands file are tagged together on
the board, and `/next`, suggesting one of them, names the rest.

**Rejected:** A separate grooming command, since the refresh is where backlog judgments
already live. A full pass on every refresh, which is slow and noisy once the backlog is
large.

**Consequences:** A grooming pass is judgment, so its findings are not tested; the
mechanics around it (the bundle field, the page tag, the one-row report, the `/next` line)
are.

---

## FW-036: A branch's environment is never a permanent one

**Date:** 2026-10-31 · **Status:** Accepted

**Decision:** `branch create`, `branch deploy` and `branch remove` refuse, before listing
origin or running any project script, a branch whose environment name is on the
project's permanent list. The list is pipeline/branch/permanent.txt, one name per line,
trimmed and lowercased, and is compared with the environment name derived from the
branch, so `Production` and `production/` are refused when `production` is listed. When
the file exists it replaces the default list; when it does not, the list is production,
staging and development. An empty slot is still empty, and `environment` still prints
any name.

**Evidence:** first-adopter's upstream flush of 2026-10-29, from its queue entry of
2026-10-26: a branch named like a permanent environment would deploy over it and remove
it when its pull request closed, and the project guarded against that by hand.

**Rejected:** Extending the default with the file's names, because a project could then
never take a default name back, and one that writes its own list has said what is
permanent. Comparing the branch name, because `Production` and `production/` name the
same environment as `production`. Refusing in `environment`, because it touches no
environment and the workflow calls it for every pull request to name its concurrency
group.

**Consequences:** A project whose permanent environments have other names must list
them, and a list drops any default it does not repeat. Closing a pull request from a
refused branch fails its remove job, having touched nothing. `deploy.sh` may still find
no environment; the operator guide says it must fail, not create one.

---

## FW-037: A project's main branch is gated by its host, or the project records why not

**Date:** 2026-10-31 · **Status:** Accepted

**Decision:** Tropis does not prevent a red merge itself; the host does. Tropis ships a
GitHub ruleset for the default branch — a pull request with no approval required, the
check `pipeline / gate` passing on a branch up to date with the main branch, no force
push, no deletion, and nobody able to bypass it — and the one command that applies it,
which a developer runs and an agent never does. The pipeline's `host` job asks GitHub on
every run whether the default branch requires a pull request and any check, whatever its
name, and whether the repository allows auto-merge, and fails, naming what is missing,
the command and the opt-out, until `.claude/project.json` records `"ungated"` with a
reason, which every run then repeats in its summary. The gate job fails when it holds the
deploy, so the required check means the run passed. Where a project records no reason,
every change reaches the main branch through a pull request that merges itself once
green, and the commit hook says so at any commit on main. This repository's release tags
a commit the main branch already holds and pushes only the tag.

**Evidence:** On 2026-10-30 a pull request here merged with its checks still queued: no
check was required, so the host's auto-merge merged at once. The gate job exited 0
whatever the stages did, so no check said a run had passed. Read from GitHub's API on
2026-10-31, unauthenticated, for this public repository: a branch's rules come back as
typed objects, `[]` for a branch with none, and the repository's answer carries
`allow_auto_merge`. With auto-merge, gh 2.89.0 deletes neither branch.

**Rejected:** A hook asking the host on every push — a network call per command. A
workflow opening an issue when the gate is missing or the main branch is red — it lands
in notifications nobody reads. Detecting whether the account's plan allows rulesets —
one message with an opt-out covers both cannot and will not. Requiring a check by name —
a project that renamed its job would fail for nothing. A GitHub App or a deploy key that
bypasses the ruleset for the release — a bypass is a way around the gate for whoever
holds it, so this repository's release became a tag instead. Reading classic branch
protection — its pull-request requirement is visible only to administrators.

**Consequences:** Until a project applies the ruleset or records a reason, its pipeline
is red on every run; setup and the update ask at that moment. A private repository on
GitHub's free plan cannot have the gate and records why. A project whose release pipeline
pushes to the main branch stays ungated until its release only tags. A project protected
by a classic rule moves to the ruleset or records that rule as its reason. The gate job
is now red when a stage failed, as the run already was. A pull request behind the main
branch waits until it is rebased.

**Amended 2026-10-31:** GitHub leaves allow_auto_merge out of the repository answer it
gives the pipeline's own token, so on the first gated run here the job failed on a
branch that was gated. The job now fails on auto-merge only when GitHub says it is off;
a missing answer is reported and not checked. The Evidence above was read
unauthenticated, which returns the field.

**Amended 2026-11-15** — the plan job's last step asks the host, in place of the host job; FW-078.

---

## FW-038: An entry that will not be done is dropped; a shelved one is only parked

**Date:** 2026-10-31 · **Status:** Accepted

**Decision:** `dropped` is a catalog status, reached from `idea` or `shaped`, for an
entry that will not be done; its value says why. It is closed like `shipped` and
`supersededBy`: out of the bands, under Closed on the board, left out of an arc's count.
`shelved` means only parked until something changes. A shelved entry is open: the board
puts it in band D, marked shelved, and it needs no row in the bands file. One function,
`arcs()`, gives every arc a state — under way, not started, parked or done — and the
board and the backlog report both use it.

**Evidence:** the board showed the harness sidecar arc as in progress though both its
entries were shelved: it left replaced entries out of an arc's count and kept shelved
ones in, while listing shelved entries as closed everywhere else. Two of this
repository's three shelved entries recorded work that was not needed, which the catalog
had no other way to say.

**Rejected:** Counting shelved as closed, since a parked entry is not resolved and an arc
holding one is not done. A flag beside the status for dropped, since there is no earlier
status to restore. A Parked section on the board, since band D already means nothing to
do until something happens.

**Consequences:** A project's shelved entries keep their meaning, but any that recorded
work nobody will do should be dropped by hand; nothing converts them. A band row on a
shelved entry is reported stale. `/next` still does not offer shelved entries.

---

## FW-039: An agent that sets a pull request to merge itself stays until main is green

**Date:** 2026-10-31 · **Status:** Accepted

**Decision:** An agent that sets a pull request to merge itself runs
`main-status.mjs --pull-request <N>` and stays until the merge and the main branch's run
have finished. The command keeps the branch up to date through GitHub's update-branch
endpoint, which merges `main` into the branch.

**Evidence:** Pull request 47 here was set to merge itself and the agent moved on. The
main branch then moved with the v0.7.1 update; the ruleset requires a branch up to date
with it, and auto-merge does not update one, so the pull request sat behind with nobody
told until the developer noticed. Read from GitHub's REST API on 2026-10-31, with gh
2.103.2: a pull request carries `merged`, `merge_commit_sha`, `mergeable_state`,
`auto_merge` (`null` when off), `head.sha` and `base.ref`, and a commit's check runs
carry each run's `conclusion` and `html_url`.

**Rejected:** Rebasing locally and force-pushing. That needs a checkout of the branch,
which a session that has already removed its worktree no longer has, and the squash
discards the merge commit anyway. Leaving the wait to each agent: that is what happened,
and the wait was never written. `gh pr` subcommands, which need GraphQL, refused in some
agent sessions.

**Consequences:** A check that is not required and fails stops the command, even though
auto-merge would still merge; the agent then reports a failure the host would have let
through. The command makes no local git change, so the session pulls `main` afterwards.

---

## FW-040: A session creates its branch in a worktree of its own

**Date:** 2026-10-31 · **Status:** Accepted

**Decision:** Every session that creates a branch does it in a sibling worktree based on
`origin/main`, and the main checkout stays on `main`. A hook refuses the branch-creating
commands in the main checkout, and `/update` creates its branch in a worktree.

**Evidence:** Two sessions in this repository's main checkout moved each other's branch,
found only when a push carried the wrong commit (the entry
`a-session-cannot-move-another-sessions-branch`). The workflow's worktree command had no
base, so it branched from whatever was checked out.

**Rejected:** Advising instead of refusing: the hook's reply arrives with the call, which
still runs, so the main checkout has moved before the agent reads the advice. Refusing
every `git checkout` and `git switch` in the main checkout: a session switching back to
`main` is the repair, and refusing it blocks that. Exempting `/update`: the same hazard
applies to its branch.

**Consequences:** An agent that is asked to switch the main checkout to an existing branch
is not stopped. A command that `cd`s into a worktree before creating a branch is judged by
where the hook runs, and may be refused; the command it prints is still correct. The
developer's own terminal is not affected.

## FW-041: A plan states its result as checks; an unstatable result is built or described, not both

**Date:** 2026-11-01 · **Status:** Accepted

**Decision:** A plan verifies its claims about the repository as it stands before
dispatch, and states every claim about the result as a check the executor runs, saying
what it prints on success and on failure, and what to do when it fails. Its author does
not carry out the work to measure what the checks should expect. Where the result can be
stated only by producing it, the author chooses while writing the plan between
describing it for an executor and building it and sending it to a fresh agent to review.

**Evidence:** Three checks in one plan could not pass, each caught only by the agent
running it (the entry `plan-checks-must-be-falsifiable`). An author rehearsed a whole
change on a throwaway copy to measure exact figures, then paid an executor to repeat it
(the entry `plans-are-accurate-without-a-rehearsal`). The rule asked for every claim to
be verified before dispatch, which reads as covering the result.

**Rejected:** Requiring the author to rehearse and record exact figures: it pays for the
work twice, and the figures stop matching when the executor's work differs in a detail.
Letting the author both rehearse and dispatch: the same cost, with two versions of the
result to reconcile. Forbidding the author from ever building: some results, prose above
all, have no checkable description short of the result itself.

**Consequences:** A plan's expected outputs are invariants and failure behaviour rather
than counts. A change built by its author is reviewed by a fresh agent, which writes the
review record; the specifying session is not its reviewer.

## FW-042: The backlog report shows product and framework work as two streams

**Date:** 2026-11-01 · **Status:** Accepted

**Decision:** The backlog report prints a product stream and a framework stream, each
with its own next step and its own Building, Ready and Blocked lists, and, with bands,
the ideas banded A or B that are ready to shape. Readiness is worked out on the whole
catalog before entries are sorted into streams, so a product entry waiting on a
framework entry shows as blocked. A next step says what to do: dispatch the plan that
delivers it when one is waiting, found by its Delivers section, or write its plan.
Arcs under way follow both streams, and with bands an arc whose next entry lost to a
higher band says so. Without bands the report still prints both streams, and nothing
about shaping or lost turns.

**Rejected:** One list across layers, where a ready entry of one layer hides the other
layer's next step. Two streams only when bands exist, which would give a project two
shapes of report and a reason not to band. Finding a plan through `refs`, which the
catalog rule keeps for the design.

**Consequences:** A project with no framework entries sees a framework stream reading
(none). The board's top box still makes one suggestion across layers; it is unchanged.

## FW-043: The board rebuilds itself through git hooks, and is the one readable view of the backlog

**Date:** 2026-11-01 · **Status:** Accepted. Amends FW-017: the page is still local and
never committed, and now keeps itself current.

**Decision:** Every set-up project's readable view of its backlog is the board,
docs/backlog-board/index.html, and nothing else: the catalog rule and the workflow's doc
closeout ask for no generated catalog document, and a project that keeps one replaces it
with the board through an entry of its own. The page rebuilds itself, without banding,
from four git hooks — post-commit, post-merge, post-checkout and post-rewrite — that run
the board's build and never fail or print. `npm --prefix .tropis install` (and `ci`)
writes them through the framework package's `prepare` script, so setup, an update that
changes that package, and a fresh clone's first install all install them, and one
install covers every worktree, which share the hooks folder. A hook the project already
has, or a hooks folder set with `core.hooksPath`, is left alone, and the install prints
the one line to add to it.

**Evidence:** Measured 2026-11-01 with npm 11.6.4 and Node v22.15.0 on Darwin arm64:
`npm ci` and `npm install` both ran a package's `prepare` script, from the package's own
folder. A board build of this repository's backlog took 0.22 seconds.

**Rejected:** An agent-tool hook after a write to the backlog — it covers agents only,
needs wiring once per tool, and misses a pull or a branch switch, which is how parallel
sessions' backlog changes arrive. FW-008 and FW-009 settle that hooks do not deliver
text to agents; this hook delivers none, but git's hooks cover more moments for every
tool and for a person alike. A file watcher — a process somebody must keep running.
Rebuilding inside each backlog command — an instruction, which a hand edit never reads.
Writing `core.hooksPath` — it would take over a project's existing hooks.

**Consequences:** An edit to the backlog shows on the page at the next commit, merge,
checkout or rebase, not while it is uncommitted; `npm --prefix .tropis run board`
rebuilds it at once. A git client that cannot find `node` on its path rebuilds nothing,
silently. A project with its own hooks folder or hook adds the printed line by hand. The
self-check installs its test tools with `--ignore-scripts`, so it writes no hooks into
this repository.

## FW-044: A release is deploy to staging then promote to production, and promoting only tags

**Date:** 2026-11-01 · **Status:** Accepted

**Decision:** A release is two steps, both started by the developer and both guided by
`/release`. Step 1, deploy to staging: every stage runs on one commit of the main
branch, staging is put back on production's version, that commit is deployed there, and
the developer checks it by hand; `/release` prints the trigger, finds the run by the
commit in its name, waits for it, reports its by-hand list, and drafts and records the
check as `/manual-check` does. On a pass, `/release` opens the promotion pull request,
which sets the version in each version file, promotes the notes and writes
`Checked on staging: yes`, and nothing else. Step 2, promote to production: the
project's own pipeline runs the shipped `pipeline.mjs promote check`, tags the commit
that pull request put on the main branch, pushes only the tag, and deploys it. A project
with nothing in `pipeline/staging/` has only step 2, and `/release` commits the version
with the notes. `/release` works out the version itself, and resumes from the notes'
last line and the newest check entry, reading the earlier wording too. The names change
throughout, as FW-030's amendment maps them; a project still on the earlier slot or
variable is refused with the command that fixes it.

**Evidence:** FW-037 left a project whose release pipeline pushes to the main branch
ungated until its release only tags, and FW-030's release made one commit above the
candidate and merged it into the main branch, so a gated project could not release
without a bypass. The bundle `release-flow` in the backlog holds the two entries this
answers, `release-tags-what-main-holds` and `release-guides-through-both-steps`. The
earlier names read as jargon to the people releasing, and "release" named the whole, the
pipeline and its last step at once.

**Rejected:** A bypass of the ruleset for the release pipeline, as FW-037 rejected. Tagging
the staged commit itself, which cannot carry the version and the promoted notes, set only
once its check has passed. Tropis shipping the whole promote pipeline, as FW-030
rejected: version files, tags and production differ per project, so Tropis ships the
check that pipeline runs. Accepting both the old and the new variable name — two names
for one thing would last forever; the slot refuses the old one and names the change.

**Consequences:** A project that deploys to staging renames its slot, its caller and its
variable, through the release's by-hand steps, and its promote pipeline stops committing
and takes the commit and the staged commit instead. Anything merged after staging is
checked needs a new deploy to staging before promotion; `/release` and `promote check`
both refuse to carry it. FW-037's condition that a project stays ungated until its
release only tags is met by following the workflow's release section.

## FW-045: A project's own settings live under .tropis/, and an update moves them there

**Date:** 2026-11-01 · **Status:** Accepted. Amends where FW-032 put the public declaration.

**Context:** FW-032 put whether a project is public in `.claude/project.json`, weighed
against a key in the README's settings and a call to GitHub, never against `.tropis/`.
The pipeline's `ungated` reason joined it there, and a project's worktree setup sat in
`.claude/worktree-setup.txt`. Then the display name was given `.tropis/project.json`.
A project would keep two settings files in two folders, and settings that apply to
every agent tool sat in a folder named after one.

**Decision:** The project's own settings live in `.tropis/project.json` — its display
name, `public` and `ungated`, as keys of one object — and its worktree setup in
`worktree-setup.txt` beside it, one command a line as before. Neither is in the record of
installed files. An update moves `.claude/project.json`'s keys into
`.tropis/project.json` and `.claude/worktree-setup.txt` to its new place, and refuses,
before changing anything, when either file is malformed or the old and new copies
disagree. The hooks and the pipeline read only the new place, since the update that
installs them also moves the files; dispatch, which reads sibling checkouts that may be
on an earlier release, also reads the old worktree setup file where there is no new one.

What stays under `.claude/`: `settings.json`, `rules/` and `commands/`, which Claude
Code reads only from there; and `rule-areas.json` and `rule-additions/`, the project's
half of the instruction layer.

**Rejected:** Moving `rule-areas.json` and `rule-additions/` too. Only the framework
reads them, but the workflow's branch rule and the commit and write hooks treat them as
one set with `.claude/rules/`, which the rules command writes from them; moving them
changes how every project edits its rules and lets nobody do anything new. Making the
worktree setup a key of `project.json` — a list of shell commands is easier to write and
read one a line. Keeping the update silent on a conflict and letting one side win —
whichever side loses, a setting is gone with nothing said. Reading both places in the
hooks — a second copy of every lookup, for a window that the update closes in one step.

**Consequences:** A project's settings are in one folder whatever agent tool it uses. An
update from an earlier release moves the files and says so; a project whose two files
disagree is told which key, and fixes it before the update runs. A checkout on an
earlier release keeps reading `.claude/project.json` with its own hooks until it is
updated.

## FW-046: A rule clause is retired only on a trial at this repository's release

**Date:** 2026-11-01 · **Status:** Accepted

**Decision:** Before each release of this repository, one rule clause is tried. It comes
from the rule file that grew most, in words, since the last release, preferably a clause
added or changed since. One fresh agent does a real task in that clause's area, on an
invented subject, with the clause removed from what it receives. The outcome goes in
docs/rule-trials.md whichever way it falls, as kept, removed, inconclusive or skipped,
with one entry per release and a clause kept once not tried again. A clause is removed
only through a branch and pull request whose commit body carries the trial as its
fresh-agent check. The step is this repository's `/rule-trial`, run before `/release`'s
Stage 1, and does not ship; a removed clause is named in that release's notes.

**Evidence:** Rule files only grow, and every clause costs context in every session that
touches its area. A fresh-agent run is the only retirement evidence the framework has,
the same one its workflow asks of any change to a rule. The developer moved the trial
from the flush sitting to the release on 2026-10-16, because a flush now reaches this
repository as pull requests.

**Rejected:** A periodic audit of every rule, which is a sweep and not a trial. Shipping
the step in `/release` for every project, since the developer's decision put it at the
framework's own release. Waiting for the spike `rule-is-measured-with-and-without`: one
run is what the entry asks for, and the command's *Run* section is the one place a
repeatable with-and-without comparison would replace.

**Consequences:** Each release of this repository starts with a trial or a recorded
skip. docs/rule-trials.md grows by one entry per release. A removed clause is named in
that release's notes, under the closing small-corrections heading.

## FW-047: A release's lockfile is the one its self-check installed

**Date:** 2026-11-01. **Status:** Accepted.

**Decision:** The framework ships `templates/package-lock.json`. The self-check installs
its test tools from it with `npm ci`, setup writes it into every project, and an update
replaces it while the project's package file is the release's.

**Evidence:** The self-check resolved the newest versions in range on every fresh install,
and a set-up project resolved its own, so a release was checked with versions its projects
need not get.

**Rejected:** Letting the self-check keep resolving the newest versions in range, since a
release would then be checked with versions no project installs from its lockfile. Writing
the lockfile at setup with `npm install`, which needs the network at setup and takes
whatever is newest that day. Recording the lockfile in the release record, since its name
varies by project and a project's own install rewrites it.

**Consequences:** The lockfile is regenerated by hand when `templates/package.json`
changes, and the self-check fails until it is. `dependency-overrides` now fires on a
regeneration rather than on any CI run. Security updates arrive through a regeneration,
which GitHub's dependency alerts on this repository prompt.

## FW-048: A run skips the stages when the same code already passed

**Date:** 2026-11-01 · **Status:** Accepted. Amends FW-028: a stage may be skipped for a second reason.

**Decision:** A run is green when its job named `gate`, or ending in `/ gate`, concluded
`success`; the run's own conclusion is not used, since a closed pull request's run is
`success` with every stage skipped. Only runs of the same workflow count. A new command,
`pipeline.mjs passed`, asks GitHub for the head commit of a pull request's last green run
(on a push to an open pull request, only for `synchronize`) or of the green run of the
pull request that merged as the commit on main, and prints it or nothing. It never fails
the run; one line in the plan job's summary says what it found or why not. `plan
--passed <commit>` first plans as before. Only if that plan runs a code stage, and the
two-dot diff (tree against tree) from `<commit>` to the head lists nothing or only prose
and framework files, it turns sanity, unit, integration and end-to-end into skips. The
framework stage still runs, `deploy` keeps its value, and a `passed=<commit>` line is
added. Otherwise the plan is exactly today's, with a stderr line saying why. On a pull
request the gate then does not redeploy (the branch's environment already holds that
code); on the push to main it deploys. Deploy to staging and promote to production do not
use the plan and still run every stage.

**Evidence:** The pipeline skipped the four filled stages only when the whole diff was prose
and framework files. Two runs retested code that had already passed. A push to a pull
request that changed only a document re-ran every stage on code the previous run had
passed. And the push to main re-ran them on a tree a green pull request run had tested:
on a gated main the squash commit's tree is the head's tree, and the push run on one such
commit took 3 min 34 s repeating the stages that tree had passed (pull request 103 of
this repository, probed with `gh` on 2026-11-01). The entry came from the first adopter's
flush of 2026-10-29.

**Rejected:** Planning a pull request from the merge base of the green run (a change the
green run had and the head dropped is missed). Relying on a run's `pull_requests` list
(empty for every run in the probe). The run's own conclusion (a closed run is green with
nothing in it). Letting a code change since the green run plan from that smaller diff (it
could run fewer checks than a code change gets today; the new path only ever turns
stages into skips). Skipping in deploy to staging (FW-030 and FW-044: it runs every
stage).

**Consequences:** The workflow token's default read access must cover actions and pull
requests, or nothing is skipped and the plan job's summary says so. Framework checks run
on every run. Whether the skip is sound on a real project can be shown only by real runs
after a release is installed.

**Amended 2026-11-15** — the lookup's jobs state the permissions they need, and a refused lookup warns; FW-077.

**Amended 2026-12-05** — the framework checks run in the plan job, and a push whose files passed skips them; FW-090.

## FW-049: The merge token is a ref outside branches and tags, taken through the API

**Date:** 2026-11-02 · **Status:** Accepted.

**Decision:** The merge token's marker is a git ref outside `refs/heads/` and
`refs/tags/`, pointing at a commit whose message names the holder and the time it was
taken. Taking it is the REST call that creates a reference, which GitHub refuses with
HTTP 422 when the ref exists. Releasing it is a push that deletes the ref and states the
commit it expects the ref to hold (`--force-with-lease=<ref>:<commit>`), so a release by
someone who no longer holds it is refused and the real holder's marker stays. Reading the
holder is a read of the ref and then of its commit, by API or by `git fetch`. The marker's
name and the command that wraps these are left to the merge-token entry,
`merges-take-turns-under-one-token`. Where a cloud session cannot push a ref that is not a
branch, it reads the marker and, when the holder is itself, deletes it through the API;
whether it can is open until the cloud probe in the sprint design's evidence section has
been run.

**Evidence:** On this repository (public, owner type `User`, with rulesets on branches
and tags only), GitHub accepted a `refs/spike/…` ref made by a push and by the API. The
API refused a second create every time; of five attempts at the same moment, exactly one
was accepted in each of three rounds. The lock form of a push (expected value empty) also
let exactly one of five through in each of six rounds, the losers being refused with
`cannot lock ref … reference already exists` or failing on a storage error from GitHub,
and none reporting success. A plain push reported `Everything up-to-date` for the held
commit and moved the ref to a descendant. The expected-value delete was refused for a stale
holder and removed the ref for the real one. The API's delete took no condition. The ref
started no pipeline run. The sprint design's section 3 and its evidence section have the
commands and replies. Source: none in particular; probes written for this repository.

**Rejected:** A plain `git push` as the take: it succeeds on a ref that is held (same
commit) and moves it (descendant), so a second session would believe it had the token.
The lock-form push as the take: it works, but under simultaneous pushes the losers often
fail on a storage error rather than the lock, which a taker cannot tell from a network
failure without reading the marker; the API replies the same way each time. The API's
delete as the release: it removes any holder's marker. A dedicated branch as the marker
(the spec's fallback): not needed, since GitHub accepts the ref. GitHub's merge queue: the pages read do not say a
personal account's repository can use one, and finding out would need a settings change.

**Consequences:** The take needs a token that may write refs through the API, which `gh`
has here. The release is a push, so it needs git over https, and a cloud session may not be
able to do it. The merge-token entry must handle a take that fails for any reason other
than 422 by reading the marker before it decides. Markers left by a crashed holder stay
until someone breaks them, as the stale-token rule says. Whether a cloud session can take
and release, and whether the merge queue is offered, are unanswered. A cloud session is
not excluded on cost: FW-053 allows any agent billed to the developer's plan.

## FW-050: A sprint session starts a team member in another tool with that tool's command line, and believes the repository over the reply

**Date:** 2026-11-02 · **Status:** Accepted.

**Decision:** When a sprint session in one tool starts a team member in the other, it runs
that tool's command line in print mode, one process per team member, in the team member's
own worktree: `claude -p` or `cursor-agent -p`, with `--output-format json`, a model, and
the task as the prompt. The team member is allowed to act unattended by exact grants and
never by granting everything: for Claude Code `--permission-mode acceptEdits` with
`--allowedTools` rules for the commands the workflow runs, and `--setting-sources project`
where the user's own settings should not reach it; for Cursor `permissions.allow` rules in
the worktree's `.cursor/cli.json`. The sprint session learns that a team member is done
when the process exits, and learns what it reported from two places in this order: the
branch and handover report on the remote (the truth), then the last line of the JSON
`result` (a claim). A final line of `SHIPPED` with no pushed branch and handover report
is treated as `STOPPED`. A team member is resumed with `--resume <session_id>` from the
same JSON. Cursor's cloud agent API is not used until it has been proven with a key.

**Evidence:** Seven trial runs on 2026-11-02 (Claude Code 2.1.300 and `cursor-agent`
2026.10.22-27dcf5f, macOS 26.2, arm64) and each tool's own documentation, in the sprint
spec's section "Second spike — evidence". Both tools pushed a branch with a handover
report under exact grants; both resumed by `session_id`; both exited 0 whether or not the
work was done; with nothing granted neither waited, Claude Code denied and reported the
denials, and Cursor refused every shell command yet still ended its reply `SHIPPED`.

**Rejected:** Reading the result only from the command's output (Cursor reported `SHIPPED`
for work it had not done). Reading it only from the repository (it does not say why a team
member stopped; the reply and `permission_denials` do). Granting everything with
`--dangerously-skip-permissions` or `--force` (not needed: exact grants worked on both
tools, and the grant-everything flags let a team member run any command). Cursor's cloud
agent API (needs an API key and a paid cloud agent, which the spike's limits did not
allow, so every call is unproven). Sending work from Cursor's command line to a cloud
agent with a leading `&` (documented only for interactive use, not run). The other ways in
the sprint spec's section 9 stay as they were: the same session, a subagent of the same
tool, and a printed prompt each need no command line and remain the fallbacks.

**Consequences:** The entry `team-members-start-in-another-tool` can be planned. Cursor's
user-level skills and configuration load into its runs with no flag to prevent it, so a
team member started that way may behave differently from the project's rules alone. Claude
Code's waiting-for-an-answer case and Cursor's exit code on failure were not observed.
Cursor's cloud agent API needs a key billed per use, so FW-053 excludes it rather than
leaving it to be proven. FW-055 keeps the command line for starting a team member in the
other tool; within one tool, team members are sessions started together.

## FW-051: Plans that share a file merge in the order they were claimed

**Date:** 2026-11-01 · **Status:** Accepted.

**Decision:** Overlap is judged at claim from the plans' File Structure tables, against
every entry in `building`. On an overlap the later plan records `Merges after` in its
header and, before merging, waits until the other has shipped or been dropped, for at
most 60 minutes, then stops naming it. The bookkeeping files (the catalog, the bands
file, the board, the release notes, the decision records) never count.

**Rejected:** Judging overlap from entry descriptions (a guess, where the plan lists every
file). Comparing lines rather than files (a rebase settles unrelated edits, and lines
move). Counting the bookkeeping files (every pair would overlap and parallel work would
run one at a time). Building a branch on another unmerged branch (needing the other's
code is `blockedBy`).

**Consequences:** FW-055 replaces the 60-minute limit with a wait that ends when the
other plan ships or leaves `building`. Two plans touching one file in unrelated places wait for each other. A
session that ignores the check still cannot put a red or out-of-date change on a gated
`main`; it only rebases more. Source: the sprint design of 2026-11-01, sections 4 and 5.

## FW-052: Pull requests take turns under one merge token, and nothing depends on it

**Date:** 2026-11-02 · **Status:** Accepted.

**Decision:** Every pull request opens under the token, whoever opens it. The ref is
`refs/tropis/merge-token`. The holder is the branch, or git's `user.name` for a
developer's hold. Where `origin` is on GitHub the take goes through the API (FW-049);
elsewhere it is the lock form of a push. A release is by the holder only, by a push
naming the commit, falling back on GitHub to the API's delete after reading the marker.
A failed take reads the marker before deciding. A take waits 30 seconds between tries
and stops after 60 minutes naming the holder. A token held by a branch with no open pull
request and no push for 30 minutes is shown as stale and broken only on the developer's
word; a hold is never stale. `/release` holds it from its first pull request to its last.

**Rejected:** A pipeline check that refuses a pull request opened without the token (the
main branch's safety would then depend on it, and a person merging on GitHub would be
refused). Breaking a stale token automatically (a slow holder would lose it mid-merge,
with nobody told). Keeping the rule in a sprint session (a session started by hand would
not follow it). The API alone (its concurrency could not be tested without GitHub, and an
origin elsewhere would have no lock).

**Consequences:** FW-055 replaces the 60-minute limit with a wait that lasts while the
holder is working and ends when the token turns stale. A waiter whose holder died stops
once the token turns stale and says so. A cloud session's release is unproven, as FW-049
says. Source: the sprint design of 2026-11-01, section 3, and FW-049.

## FW-053: Every agent Tropis starts is paid for by a plan the developer already has

**Date:** 2026-11-02 · **Status:** Accepted.

**Decision:** The *plan-only* limitation. An agent Tropis starts, or tells someone to
start, runs signed in to a subscription the developer already pays for, and nothing it
does adds a charge on top. It binds all of Tropis, not only the sprint: `/dispatch`, a
sprint's team members, and any later command that starts an agent. Allowed, wherever it
runs: a session in the developer's tool, a subagent, another tool's command line, and a
cloud session, each signed in to the developer's plan. Excluded: an API key billed per
call (none is passed, `--bare` is not used because it needs one, `ANTHROPIC_API_KEY` is
removed from what a started agent inherits, and Cursor's cloud agent API is not used); and
a model that costs extra on the developer's plan. When a plan's allowance runs out, the
work stops and says so rather than spending more. Keeping overflow billing switched off
(usage credits on a Claude plan, on-demand usage in Cursor) is the developer's: Tropis
cannot read an account's settings and says so rather than claiming to check. The
limitation is named so that a later setting can lift it by that name; no setting exists.

**Evidence:** The vendors' pages, read on 2026-11-02. Anthropic's article on the Agent SDK
with a Claude plan says that, signed in with a plan, the SDK and `claude -p` draw from the
subscription's limits; a change announced for 2026-06-15 that would have moved them to a
separate credit was paused. Claude Code's cloud-sessions page says they are on Pro, Max,
Ultra and Team, count toward the plan's limits, and carry no separate charge for the VM.
Anthropic's Pro and Max article says continuing past a limit takes usage credits, billed
at API rates, and that a set `ANTHROPIC_API_KEY` makes Claude Code bill the API instead
of the plan. Cursor's models-and-pricing page says the included pool is shared by the
editor, the command line and cloud agents; its cloud-agent page says cloud agents use the
plan's usage at the model's rate, need Premium or higher, and ask for a spend limit on
first use, past which use is billed on demand. No page reached says how the cloud agent
API bills. Third-party pages quoting Anthropic say Claude Fable 5.1 is included on Max up
to about half the weekly allowance and needs usage credits on Pro; the official article
was not reached. Source: none in particular; the pages above.

**Rejected:** Excluding cloud agents as such (the cost is in per-call keys and overflow
billing, not in where an agent runs; a Claude cloud session bills to the plan). Checking
the account's overflow setting (no page offers a way to read it). Building the setting now
(nobody needs it yet; the name is the seam).

**Consequences:** FW-050's Cursor cloud agent API is excluded for as long as this holds,
rather than waiting on a key. A cloud session is allowed on cost; whether it can take and
release the merge token is still FW-049's open probe. Removing `ANTHROPIC_API_KEY` from a
started agent's environment is built with the entry `team-members-start-in-another-tool`.
Whether a model is included depends on the developer's plan, so the model picks cannot be
judged without knowing which plans the developer has; the entry
`agents-run-on-the-most-efficient-model` takes that up. Source: the brainstorm of
2026-11-02 with the developer.

## FW-054: A rule carries its mechanism, and the incident behind it is one pointer away

**Date:** 2026-11-02 · **Status:** Accepted.

**Decision:** A shipped rule states each constraint and why it holds. The occasion it
was learned on (who hit it, when, in which plan, what it cost) lives in an incident
record that mirrors the rule file, `rules/incidents/<name>.md`, and the rule points at
the record's section with `` `.tropis/rules/incidents/<name>.md#<slug>` ``. The records
ship beside the rules, installed at `.tropis/rules/incidents/`, and no agent tool loads
them. A project's own rule or addition keeps its incidents in
`docs/rule-incidents/<name>.md`, the same way. The fourth question of the capture check
in the capture-learning command asks of each sentence whether it is mechanism or
provenance, and the rule-incidents guard holds pointers and records together.

The split is judged, not mechanical: the test is whether removing a sentence would
change what an agent does in a case the rule does not literally cover. A clause kept
inline because its occasion is the only statement of the failure mode is listed in
`rules/incidents/README.md`, under *Kept inline*, which also records what the split
bought in bytes and words.

**Rejected:** Moving the incidents into this decision log (a decision records a choice
and its alternatives, an incident what produced a constraint; mixing them stops the log
being scannable). Deleting the stories (unrecoverable, and they persuade a person
reading a rule for the first time). Keeping the records only in this repository, with
pointers as web addresses (not one pointer away in an installed project, and a moving
target). A convention for new rules only (leaves every shipped rule as it is, and the
accretion resumes).

**Consequences:** Every session in a rule's area pays only for the mechanism. A rule
that reads as unexplained after a story leaves it has lost its mechanism with the story,
and no guard sees that; the read-through at writing and at review is what catches it.

## FW-055: A sprint starts its whole team on the developer's word, and team members wait for events, not for the developer

**Date:** 2026-11-02 · **Status:** Accepted.

**Decision:** When the developer agrees a sprint and says to start it, the sprint session
starts every team member in it in that same turn, as ordinary sessions of its tool that
the developer can open and watch. Nothing is started later, so no start depends on a turn
the developer typed. A team member whose entry is `blockedBy` another waits in its own
session, in a background wait that ends when that entry ships, and then carries on; if
that entry is parked, it stops and says so. Every wait in a team member's life ends on
something happening, not on a clock: the wait for a plan it merges after ends when that
plan ships or leaves `building`, and the wait for the merge token lasts while the holder
is working and ends, with the team member stopping and naming the holder, only when the
token turns stale. Time only marks a holder or a waiter as stale in the status.

What the developer approves is the agreed sprint: its entries, order and bundles, each
carried through the whole workflow to its own merge. A team member stops only for a
judgement only the developer can make, a check by hand, or work outside the sprint, and
then ends `PARKED: <why>` or `STOPPED: <why>` in its own session. What a team member may
run is left to the tool's own permission settings; the sprint adds no limit of its own,
and a permission the tool asks for is answered in that team member's session. The sprint
session lists stopped team members first in its status, tells the developer through the
tool's notification where there is one, and the developer answers in the team member's
own session. Starting a team member in the other tool stays FW-050's command line.

**Evidence:** Running a sprint by hand in the Claude desktop app on 2026-11-01 and
2026-11-02. A session there may start another session only on a turn the developer
typed: a turn begun by another session's message, a background notification or a Remote
Control message is refused the start and can only leave a card for the developer to
click, and a session that was itself started by a session cannot start sessions. Each time
a dependency shipped and the sprint session was woken to start the next entry, the entry
waited for the developer. Messages between sessions, and a session woken by its own
background command, went through with nobody present. Separately, the waits shipped with
FW-051 and FW-052 stop after 60 minutes, and a stopped team member also needs the
developer to start it again. Source: none in particular; the brainstorm of 2026-11-02
with the developer.

**Rejected:** Starting each team member when its turn comes (refused on every turn the
developer did not type, which is what made the developer type "continue" between
entries). Starting team members through the tool's command line in the background, in the
same tool (works unattended, but they do not appear in the tool's interface, so the
developer loses sight of them). Subagents of the sprint session (unattended too, but the
developer cannot open one). A list of exact command grants recorded by the sprint (what
an agent may run belongs to the tool's settings; the sprint's job is to stop asking, not
to add limits). Waits with a time limit (each one that runs out is another stop the
developer must restart).

**Consequences:** The whole team exists from the start, mostly waiting, so the tool's
list of sessions holds every entry of the sprint at once. An entry the developer slides
in later is started on that turn, which the developer typed. Whether a session keeps
waking from its own background wait over hours is not yet observed; the entry
`sprint-plans-and-runs-a-team` checks it in Claude Code, and how Cursor's sessions do it
belongs to `team-members-start-in-another-tool`. Changing the shipped waits of FW-051 and
FW-052 is the entry `waits-end-when-something-happens`. A holder stuck on a permission
prompt for longer than the stale time turns stale, and its waiters stop; that needs the
developer anyway.

## FW-056: A sprint session plans and reports, and the workflow carries every team member's rule

**Date:** 2026-11-02 · **Status:** Accepted.

**Decision:** `/sprint` proposes about 20 story points from the top of the ranking —
ideas and shaped entries banded A or B, in the order `/next` suggests them — and keeps
the agreed sprint in `.git/tropis/sprint.json`, local and shared by every worktree. On
the developer's word it starts every team member at once, as FW-055 says: a session of
its own tool per entry or bundle, or, where the tool cannot start sessions, itself, one
entry at a time. Every team member is given the same brief, pointing at the workflow's
*Delivering an entry*, whose steps — the wait for a blocker first, which ends only when
the blocker ships or is dropped, parked or stopped — the reasons to stop, and the last
lines apply to any session delivering an entry. A team member records its own `PARKED`
or `STOPPED` in the sprint file, which every worktree of the checkout shares. The
sprint's status is read from the backlog on `origin`'s main branch, the open pull
requests and the merge token, lists stopped and parked team members first, and reads
from the sprint file only what nothing on GitHub shows: planning, parked, stopped.

**Rejected:** Keeping the team member's rules in the sprint command (a session started
by hand would not follow them). Committing the sprint file (a sprint is the
developer's working state, not the project's). Reading a team member's `SHIPPED` as
shipped (FW-050: a reply is a claim; the main branch is the truth). The sprint session
recording every team member's last line (it is not always woken when one ends; the
team member writing its own mark needs nobody). A tie-break by rank at merge (the
spec's non-goal). Starting team members in another tool
(`team-members-start-in-another-tool`).

**Consequences:** A sprint session whose conversation is reset picks the sprint up from
the file. A session the developer started by hand shows in the status only as an open
pull request no sprint entry accounts for. A team member's mark reaches only sessions on
the same machine, which is where FW-055's team runs. A Claude desktop app session waiting
three hours on its own `sprint.mjs wait`, with nothing else pending, was woken by that
command ending 17 seconds after the blocker shipped (Claude Code 2.1.300, macOS 26.2,
arm64, 2026-11-02); this was seen once, in that one tool. Source: the sprint design of
2026-11-01, sections 1, 2, 5 to 9 and 11, and FW-055.

## FW-057: Inside a tier, picks go least usage first, and dispatch names one the developer's subscriptions include

**Date:** 2026-11-02 · **Status:** Accepted.

**Decision:** `/refresh-model-tiers` still places each model in a tier on fitness alone,
and now lists a tier's models least usage per task first, measured as cost per task on
one shared board at one effort setting, and records which subscriptions of each
supported tool include each pick. Which subscriptions the developer holds is read from
what the tools report, asked of the developer when that cannot be matched, and kept in
`<git common dir>/tropis/subscriptions.txt`, never committed. `/dispatch` prints the
first pick for the plan's tier, then for each tier above, that a recorded subscription
includes, and names none when none is.

**Evidence:** Read on 2026-11-02. Anthropic's article on Fable models says they are
included on some Claude subscriptions, up to half the weekly limits, and run on usage
credits on others; no vendor page gives how fast each other model draws a subscription.
Cursor's models page says third-party models are billed at the model's API list price,
outside the included pool. Artificial Analysis shows Claude Sonnet 5.5 and Claude Opus
5.5 at about $10 per task each at max effort, though Sonnet's token price is half
Opus's: a per-token price would have ranked them wrongly, and cost per task on one board
did not. A tool's report can name a plan its vendor lists only as legacy, and does not
say whether a team seat is premium. Source: none in particular; the pages above.

**Rejected:** Ranking by list price per token (it hides a model that spends more
tokens, as FW-027 found). Letting usage move a model between tiers (it would put a
cheaper, less capable model on work it cannot hold). Recording the developer's
subscriptions in the picks file (it is committed, and in a public project anyone reads
it). Trusting the tools' reports without asking (they cannot always be matched to the
vendors' names).

**Consequences:** FW-027's *cost is left out* now covers placement only. A picks file
from before this has no inclusion table; `/dispatch` still prints its picks and says to
refresh. A sprint's team members and the reviewers Tropis starts get a tier through the
entry `team-members-and-reviewers-run-on-a-tier`.

## FW-058: A wait for the token stops on a stale holder, judged by the branch alone off GitHub

**Date:** 2026-11-02 · **Status:** Accepted.

**Decision:** `merge-token.mjs take` and `plan-overlap.mjs --wait` have no time limit
unless `--timeout` gives one. The token wait asks, each round, whether the holder is
stale, as `/next` does, and stops naming the holder and the command that breaks the
token when it is; the merges-after wait goes ahead when no entry it waits on is
`building` on origin's main branch. Where `origin` is not on GitHub, pull requests
cannot be asked, so a token held by a branch for 30 minutes is stale when that branch is
absent on `origin` or has had no push for 30 minutes; the status line says so too.

**Rejected:** Keeping a limit where `origin` is not on GitHub (two behaviours to explain
for one wait). Never judging staleness there (a waiter whose holder died would wait
forever, which FW-052's limit existed to prevent). Going ahead on `shipped` or `dropped`
only (an entry parked back to `shaped` would hold its followers forever).

**Consequences:** A session runs both waits as background commands that wake it; a
tool that cannot keep a command running for hours ends the wait early, and running the
same command again resumes it. Implements FW-055 for the waits shipped with FW-051 and
FW-052. Source: the entry `waits-end-when-something-happens`.

## FW-059: A team member in the other tool is a detached run that waits, works and is judged by the repository

**Date:** 2026-11-02 · **Status:** Accepted.

**Decision:** `sprint.mjs launch <id>` starts a team member in Claude Code's or Cursor's
command line as a detached process and returns at once. The process waits for what the
entry is blocked by, then runs the tool in print mode with `stream-json` output, in a
worktree of its own beside the checkout, on exact grants (one list of commands the
workflow runs, never a shell) and with no API key in its environment. When the agent
exits, the process judges its last line against `origin/main` and writes the result
where `sprint.mjs status` and `sprint.mjs watch` read it. A `SHIPPED` the main branch
does not show is recorded as `STOPPED`.

**Evidence:** FW-050's runs, and this entry's live runs on 2026-11-02 recorded in
its plan's review record: one run per tool that did its task and one that claimed
`SHIPPED` without doing it, each judged as the decision says.

**Rejected:** Blocking until the agent exits (a sprint session whose tool cannot run a
background command could then start only one team member per turn, against FW-055).
`json` output, as FW-050 ran it (nothing to follow while the run works). The project's
own permission settings alone, as FW-055 has for sessions (a command-line run cannot
ask anyone, and a project with no allow rules would be refused every command; the
grants file is written only where the project has none). A shell among the grants (it
grants everything).

**Consequences:** A team member started this way does not appear in the developer's
tool until its run ends; the developer follows its log and opens it with `--resume`.
`--model` is passed through as given; which model is
`team-members-and-reviewers-run-on-a-tier`. Ending or dropping a sprint does not stop
a run.

## FW-060: Team members and fresh reviewers run on the Large tier's included pick

**Date:** 2026-11-02 · **Status:** Accepted.

**Decision:** An agent Tropis starts that runs no plan is given a model as an executor
is, from a tier. A sprint's team member, the probe of a fresh-agent check and a fresh
reviewer of work its author built each run on the Large tier, and on the first Large
pick that a subscription the developer holds includes — the pick `/dispatch` names for
a Large plan. `sprint.mjs start` and `add` print it for a sprint whose team members
start as sessions; `node .tropis/scripts/dispatch.mjs --tier <tier>` prints it for any
tier, and the workflow and the planning rule tell whoever starts a probe or a reviewer
to run `--tier Large`. Where no pick is named, the agent starts on the tool's default
model, and the line says why.

**Evidence:** `framework/model-tiers.md` defines Large as open-ended judgement with no
mechanical check, and each of these agents does exactly that: a team member shapes,
plans and reviews; a probe or a reviewer judges work with only the repository. FW-057
lists a tier's picks least usage per task first, so the first included Large pick is
the least usage that keeps the tier's quality. Source: none in particular; the sprint
design §2 and §9 and FW-057.

**Rejected:** A tier per agent kind, such as Medium for a probe (a probe that fails for
want of capability reads as a defect in the rule it was testing). A setting naming
each agent kind's tier (nothing needs a different tier yet; the tier is written once
in each script and document, and that is the seam). Leaving the model to whatever the
session started with (that is what this replaces: the developer's default model,
whatever it costs).

**Consequences:** A team member started in another tool's command line (FW-059) runs
on this pick in its own tool (FW-062). An executor's own review
subagents are its business and are not covered. The repository's
own `/rule-trial` is not shipped and is left as it is.

## FW-061: The backlog's words change; its files and fields keep their names

**Date:** 2026-11-02 · **Status:** Accepted.

**Decision:** Everything people and agents read says the backlog, backlog item, epic
and effort points, where it said the catalog, entry, arc and effort. The file
`feature-catalog.yaml`, the `effort` and `effortWhy` fields, the item types (feature,
improvement, bug, spike, chore), the statuses and code identifiers keep their names,
so a project takes the release with no update step. The guard `backlog-words` refuses
the old words in the framework's prose.

**Rejected:** "User story" for a backlog item (an item keeps its type: a bug or a spike
is not a story). "Story points" (the effort score is not a story point estimate; the
developer's call). Renaming fields or the file to `backlog.yaml` (an update step in
every project for words nobody reads while planning).

**Consequences:** Decisions before this one, incident records, specs and plans keep the
words of their day. A project's own text is its own. Narrows §10 of the sprint design.
Source: the backlog item `backlog-speaks-in-epics-stories-and-points`.

## FW-062: A launched team member runs on the Large pick its own tool's subscription includes

**Date:** 2026-11-02 · **Status:** Accepted.

**Decision:** `sprint.mjs launch` without `--model` starts the team member on the first
Large pick that the developer's recorded subscription in that tool includes, passed by
the name that tool's command line takes, which the picks file's inclusion table gives
in a fourth column, `Command-line name`. Where no pick can be named it says why and
starts the tool on its default model. `--model` still overrides.

**Rejected:** The pick `/dispatch` names whatever its tool (it may be in the other
tool). Deriving the command-line name from the display name (Cursor's ids follow no
one rule). Asking the tool at launch (Claude Code has no list command).

**Consequences:** A picks file written before this has no fourth column; `/dispatch`
reads it as before, and `launch` says the names are missing until
`/refresh-model-tiers` runs. Completes FW-060 for FW-059's team members. Source: the
backlog item `launched-team-members-run-on-the-large-pick`.

## FW-063: The merge token is a branch, and a cloud session merges through its own GitHub tools

**Date:** 2026-11-03 · **Status:** Accepted; built by the backlog item
`cloud-team-member-merges-its-work`.

**Decision:** The merge token moves from `refs/tropis/merge-token` to a branch, the same
one for every session wherever it runs, so a session on the developer's machine and one
in the cloud take turns under one token. Taking it is a push with an empty lease, as now.
Releasing it replaces its commit with one whose message says `holder: none`, so a free
token is that branch with that commit, never a missing ref. A session where `gh` cannot
write, such as a Claude Code cloud session, opens, updates and sets its pull request to
merge with its own GitHub tools, and waits for it by subscribing to the pull request's
activity. A squash merge takes its message from the pull request's title and
description, which this repository's settings now say (`squash_merge_commit_title`
`PR_TITLE`, `squash_merge_commit_message` `PR_BODY`, set 2026-11-03), so a session whose
tool cannot pass a subject and body sets them as the pull request's title and
description. Tropis's setup sets the same for every project.

**Evidence:** A probe on 2026-11-03, Claude Code 2.1.317 in a Claude Code cloud session,
Linux x86_64, on this repository. Every push to a ref outside `refs/heads/` was refused
with HTTP 403, and so was every write through `gh`. A branch used as the token was taken
with an empty lease, refused a second take, and was released by replacing its commit;
deleting it was refused. The session's GitHub tools opened a pull request, set
auto-merge as a squash and turned it off, updated its branch and closed it, and a
subscription woke the session on each check result. The tool that sets auto-merge takes
no subject or body. No setting the session could see allows `gh` writes. The findings
are in the cloud-sprint design of 2026-11-03, under The answer.
Source: none in particular.

**Rejected:** A token on `refs/tropis/` for local sessions and a branch for cloud ones
(two tokens would not exclude each other). Cloud team members merging without the token
(they would race and re-run checks, which FW-052 exists to stop). Each cloud team member
squashing its branch to one commit before its pull request (a step on every merge, where
one repository setting does it).

**Consequences:** Supersedes FW-049's choice of a ref outside heads and tags. The token
branch shows in the branch list; the main branch's ruleset does not cover it, and
automatic deletion of merged branches never touches it because it is never a pull
request's head. A cloud session cannot delete a branch, so it never deletes the token.
Projects already set up take the new token location, and the squash setting, through
their update.

## FW-064: A fresh clone is told the subscriptions by a variable, and a cloud session works on the plan's branch

**Date:** 2026-11-03 · **Status:** Accepted; built by the backlog items
`cloud-session-knows-the-subscriptions` and `cloud-session-works-on-a-plan-branch`.

**Decision:** Where a machine has no local subscriptions record, as in any fresh clone
and so in a Claude Code cloud session, `TROPIS_SUBSCRIPTIONS` holds the same
`<tool>: <subscription>` lines separated by `;`. One reader, `readSubscriptions`, serves
`/dispatch` and the sprint: the local record wins where both exist. The variable is set
in the cloud environment's settings, never in a committed file. A cloud session starts on
a branch the cloud assigned it and leaves that branch alone: it creates each plan's
branch in a worktree from `origin/main` and pushes that, as every session does.

**Evidence:** A cloud session on 2026-11-03, Claude Code 2.1.317, Linux x86_64, printed
that the subscriptions were not recorded on its machine. Pushing branches with other
names than the assigned one worked.
Source: none in particular.

**Rejected:** A committed record (personal, and this project is public). Asking the
developer in every cloud session (a sprint session starts team members unattended).
Working on the assigned branch (it is not the plan's branch, and a squash merge of it
would carry other work).

**Consequences:** A developer who wants the included model named in the cloud sets one
variable once. Nothing changes for a local session. The no-record message names the
variable.

## FW-065: The sprint's record is a branch on origin, changed by a push with a lease

**Date:** 2026-11-03 · **Status:** Accepted; built by the backlog item
`sprint-record-outlives-its-session`.

**Decision:** The agreed sprint is kept on `origin`, as the file `sprint.json` in the last
commit of the branch `tropis/sprint`, in place of a local file. Every command that changes
the sprint reads the branch, applies its change to the record read, and pushes a new
commit with a lease on the commit it read; a push refused because another session moved
the branch first reads again and applies the same change again, up to five times, then
stops with one line. So a sprint session resumed in a new cloud container or on another
machine finds the sprint under way, and a team member's mark or note from its own
checkout reaches it. The branch is never deleted: an ended sprint is a commit whose tree
is empty, because a cloud session cannot delete a branch (FW-063). Where there is no
remote named origin the record stays in the local file, and a record an earlier release
kept in that file is carried to the branch by the next change, then the file is removed.
The team folder and the subscriptions record stay on the machine.

**Evidence:** A cloud session reported on 2026-11-03 (Claude Code 2.1.317, Linux x86_64)
that its container is reclaimed after inactivity, taking the local file with it, and that
it can push branches with a lease but not refs outside branches or deletions (FW-063).
In the cloud-sprint design of 2026-11-03, under What a cloud session hit.
Source: the merge token's mechanism (FW-063), in this repository; nothing else.

**Rejected:** Keeping the file local and committing a copy to the main branch on each
change (every change would need a pull request). A ref outside branches (a cloud session
cannot push one).

**Consequences:** The branch shows in the branch list and nothing deletes it. Each change
costs one fetch and one push, and a sprint command without a reachable origin refuses to
change the record, and reads the last fetched copy.

## FW-066: A wait that may outlast the container is checked once, from a wake the session schedules

**Date:** 2026-11-03 · **Status:** Accepted; built by the backlog item
`cloud-waits-wake-on-a-schedule`.

**Decision:** The three waits a delivery runs — for what a backlog item is blocked by,
for the plans a plan merges after, and for the merge token — each take `--once`: one
check, then exit. Where the wait would go on, it exits 5 with a line starting `Still
waiting:` that names the blockers or the holder; every other exit keeps its meaning, and
`--once` with `--timeout` is refused. The workflow tells a session whose processes may
not outlast its idle time, such as a Claude Code cloud session, to run each wait with
`--once`, and on exit 5 to schedule a wake 30 minutes later with its own scheduling tool
that survives a restart (`send_later` there), naming the command to run again, and end
the turn. This follows FW-055: a wait still ends when its event happens, and the wake
only decides when to look.

**Evidence:** A cloud session measured on 2026-11-03 (Claude Code 2.1.317, Linux x86_64):
an idle container was replaced after about two hours, ending every process while files
survived; the shell tool stops a background command after two hours; a wake set with
`send_later` for 20 minutes arrived 35 seconds after its minute, as the session's own
turn. In the cloud-sprint design of 2026-11-03, under The answer. Source: the existing
waits in this repository; nothing else.

**Rejected:** One long background command (capped at two hours, and ended by a container
replacement). A scheduler inside the container such as cron (it lives in the container and
goes with it). A shorter interval (more turns for an event that takes hours).

**Consequences:** A long wait in the cloud costs about two turns an hour, and a wake
may arrive up to a minute late. A session that cannot schedule a wake keeps to the
background command and its limits.

## FW-067: Large admits only models level with the best selectable pick

**Date:** 2026-11-03 · **Status:** Accepted; built by the backlog item
`large-tier-anchors-on-the-best-pick`. Amends FW-027's placement rule for Large. Its
reading of each model at its best score is replaced by FW-069.

**Decision:** `/refresh-model-tiers` places a model in Large only when, on every board
scored from 0 to 100 that scores it, it is within 1 point of the highest score any
selectable model has there. Each model is read at its best score on the board, with the
effort setting recorded, and a figure taken below the model's highest supported effort is
marked. A board on another scale keeps a model out only where it states an uncertainty
and the two ranges do not overlap. A model no 0-to-100 board scores stays out of Large;
where the boards disagree on the best, Large holds each model highest on some board,
marked contested. Every other tier is placed as FW-027 says, and usage still orders
models inside a tier (FW-057).

**Evidence:** The spike `large-tier-admits-on-judgment-evidence` (its finding of
2026-11-03) found nothing that tells a Large model from a Medium–large one on the work
Large is defined by. Every board the picks use grades its tasks mechanically; the boards
nearer to judgment were unreachable from the session or second-hand; and a pilot review
with four seeded judgment defects, run eight times, was found in full by Claude Haiku
5.5, Sonnet 5.5 and Opus 5.5 alike. The rule then in use admitted a model level with one
already in Large: Gemini 4 Argon joined on 2026-11-02 for being level with Claude Fable
5.1, which is below Opus 5.5 and Sonnet 5.5 on every board. The developer chose the
1-point margin on 2026-11-03. Source: none in particular; the finding above.

**Rejected:** Keeping usage order across a tier whose members are not all fit for it
(FW-057 puts the cheapest first, so the least fit would run every Large plan). Admitting
on GDPval-AA (unconfirmed from its own page, and second-hand it puts a Medium–large model
between Opus and Sonnet). A project-owned judgment battery (the cheap version did not
separate even Large from Small–medium, and one that might costs dozens of runs per model
at every roster change). A fixed list of flagship models (a vendor's positioning, not
evidence). A margin judged per pass (the bar would move with whoever ran the pass).

**Consequences:** Applied to the 2026-11-02 figures, Large is Claude Opus 5.5 alone, and
Sonnet 5.5, Gemini 4 Argon and Fable 5.1 move to Medium–large. Every Large plan, sprint
team member and fresh reviewer then draws on Opus 5.5, about three times Sonnet 5.5's
usage per task on CursorBench 4.0 at High; a developer short of allowance lowers a plan's
tier by reshaping it so a check exists, not by a cheaper model standing in. Every
subscription that includes a Large pick today includes Opus 5.5.

## FW-068: Cursor receives what AGENTS.md imports as an always-applied rule

**Date:** 2026-11-04 · **Status:** Accepted; built by the backlog item
`framework-reaches-every-tool`.

**Decision:** The rule generator reads the import lines of the root `AGENTS.md` and
writes each imported file as `.cursor/rules/imported-<basename>.mdc` with
`alwaysApply: true`. Its `--check` fails when one is missing, stale, edited by hand or
extra, and when an import names a file that does not exist; the self-check plants a
missing one. The entry file's fallback paragraph stays, reworded to read the workflow only
when it is not already in context.

**Evidence:** The framework-doc-delivery finding (2026-11-04) shows Claude Code loads the
workflow before any tool call through the import, and that Cursor does not expand the
import, so it has the workflow only if its agent obeys the fallback sentence, which
nobody has measured. The rule-delivery measurement (Cursor 3.24.12, 2026-10-15) shows an
always-applied rule reaches a Cursor agent. Source: none in particular.

**Rejected:** Keeping only the fallback sentence (unmeasured, and a delivery that depends
on the agent choosing to follow an instruction is what the first requirement of
rule-delivery rules out). Measuring in Cursor first (needs the developer's machine, and
the projection makes the answer moot). Projecting the workflow by name (a project that
imports a second document would not get it).

**Consequences:** A project gets the file at its next update, and it follows each
release's workflow. Cursor spends on the workflow the context Claude Code already spends
on it. The fallback paragraph stays for projects not yet updated. A project rule named
`imported-<x>` is refused.

## FW-069: The picks are judged at the effort each tool starts a model at

**Date:** 2026-11-04 · **Status:** Accepted; built by the backlog item
`picks-are-judged-at-the-default-effort`. Replaces FW-067's reading of each model at its
best score.

**Decision:** `/refresh-model-tiers` judges each pick at the lowest effort a supported
tool starts it at: Claude Code's documented default for the model; Cursor's documented
default, or the effort a Cursor plan fixes; and, where Cursor states no default, the
effort the pick's Cursor command-line name selects. The picks file records those efforts
and the pages they came from. Each board is read at its row for that effort. Where a
board has none, its nearest row is read and the placement marked inferred: a figure that
may overstate a model never lifts it into a higher tier or sets Large's highest score,
one that may understate it never keeps it out, and a board that scores a model only
above its judged effort does not confirm it for Large. Usage per task is still read at
one effort for every model (FW-057).

**Evidence:** Claude Code's model-configuration page, read 2026-11-04: Opus 5.5, Sonnet
5.5 and Haiku 5.5 default to medium, and every other model that supports effort to high.
Neither `/dispatch` nor `sprint.mjs launch` sets an effort. The picks of 2026-11-03 read
each model at its best row, mostly max: Sonnet 5.5 sat in Medium–large on CursorBench
4.0's 55.5% at Max, and scores 39.2% at Medium, level with Gemini 3.8 Flash and below
Grok 4.7; Artificial Analysis's Intelligence Index v5.0.1 shows the same fall, 54 at max
against 31 at medium. Source: none in particular; the pages above.

**Rejected:** Starting each model at the effort the boards scored it at (the developer
chose the tools' defaults on 2026-11-04: a default is the vendor's own trade-off, and a
higher setting draws on the subscription faster). Judging a pick once per tool, so one
model sits in two tiers (the tier table has one row per model, and `/dispatch` reads it
by name). Reading every model at its best and marking it (that is the reading this
replaces).

**Consequences:** On the figures read 2026-11-04, Opus 5.5 at medium stays alone in
Large. Gemini 4 Argon, highest on CursorBench 4.0 at its medium default, stays out:
Artificial Analysis scores it only at high. Sonnet 5.5 moves from Medium–large to
Small–medium, Muse Wonder from Medium–large to Medium, GPT-5.6 Sol from Medium to
Small–medium and GPT-5.6 Terra from Small–medium to Small. Claude Code then has no pick of
its own in Medium or Medium–large but Fable 5.1, so a plan of either tier runs on Fable
5.1 where Max, Ultra or Team Premium includes it, the most expensive pick per task, and
on Opus 5.5 on Pro and Team Standard.

## FW-070: A plan runs on the included pick that costs least per task in its tier or any tier above

**Date:** 2026-11-04 · **Status:** Accepted; built by the backlog item
`tier-falls-through-to-the-cheapest-included-pick`.

**Decision:** `/dispatch`, `dispatch.mjs --tier`, and `sprint.mjs start`, `add` and
`launch` name, of the picks for the tier and every tier above it that a subscription the
developer holds includes, the one whose usage per task is least. Usage is the first
dollar figure in the pick's `Usage per task` cell. A pick with no figure ranks after
every pick with one; on a tie, the pick met first going up wins, so the plan's own tier
keeps it. Where no included pick has a figure, the first included pick going up is named,
as before, and the line says why.

**Evidence:** Stated by the developer on 2026-11-04. Once the picks are judged at the
effort each tool starts a model at (FW-069), Claude Code has no included pick in Medium
or Medium–large but Claude Fable 5.1, so on Max, Ultra and Team Premium a plan of those
tiers ran on Fable 5.1, $9.08 per task on CursorBench 4.0 at High, while Opus 5.5, a
Large pick included on the same subscriptions, costs $3.97. FW-057 places on fitness
alone, so every pick in a tier above is judged able to do a lower tier's work. Source:
none in particular.

**Rejected:** The plan's own tier first, going up only when it has no included pick
(FW-053's and FW-057's rule: it put Medium work on the most expensive pick per task).
Going past the first included pick only to a cheaper one and stopping at the first tier
that has one (the developer's first statement of the item, replaced the same day: it
still misses a cheaper pick two tiers up). Ranking an unmeasured pick by its place in the
table (a pick with no figure cannot be shown to cost less). Letting usage move a model
between tiers (FW-057 still rejects it: this changes which tier's pick runs, never where
a pick sits).

**Consequences:** Amends the "first included pick" of FW-053, FW-057 and FW-060. Inside
a tier the picks are still listed least usage first, so a Large plan, a team member and a
fresh reviewer get the pick they got before unless the table's order and its figures
disagree. A plan of a lower tier may run on a more capable model than it needs when that
model costs less per task.

## FW-071: A command's fill-ins are named blocks carried by name

**Date:** 2026-11-05 · **Status:** Accepted; built by the backlog item
`commands-have-named-fill-ins`.

**Decision:** A command holds what is the project's to make in fill-ins: project-owned
blocks whose begin marker names the fill-in, any names it had before, and its purpose,
on one line — `begin <name> (was <old>, …) — <purpose>`. The end marker is unchanged, so
the fingerprint, the drift check and every guard that finds blocks read a fill-in as a
block, and the purpose, outside the block, is part of the fingerprint. Taking a release
carries each fill-in by its name, or by the first former name the project has, whatever
the order. A fill-in carried under its own name with the same purpose is not reported.
The take lists one that is renamed, whose purpose changed, that is new (it holds the
shipped text), or that the release dropped, printing the text of a dropped one. A
project's single unnamed block from an earlier release is moved into the named fill-ins
once: whole when there is one fill-in, otherwise each `- <Label>:` item into the
fill-in named after its label, with the shipped help comments dropped and what finds no
fill-in printed. The six commands that held a block hold named fill-ins; `/release`'s
one block became ten value fill-ins and four behaviour fill-ins. Blocks in shipped
scripts stay unnamed and are carried by position, as before.

**Evidence:** The finding at docs/superpowers/specs/2026-11-04-command-slots-finding.md
counted the changes projects made to shipped commands: 23 of the 40 are the project's to
make and fit a fill-in. Today's take carried one unnamed block by position, so a label
the release renamed was carried silently under the old name, and any change in the
number of blocks wrote a `.new` file. Built by the plan
docs/superpowers/plans/2026-11-05-commands-have-named-fill-ins.md. Source: none in
particular; the finding's prototype was read for the idea.

**Rejected:** The prototype's separate slot marker (a second syntax every tool that reads
blocks would have to learn, for no gain). Taking a new shipped default into a fill-in the
project never changed (the take keeps no copy of earlier shipped texts to compare with,
so a project's body is always carried). The two transitional fill-ins of `/feature` and
`/idea`, which served only generated documents FW-043 retires.

**Consequences:** The take's report gains a *Fill-ins* list, and the version check
prints the same lines; `/update` reads it with the developer. A command edited outside
its fill-ins is still forked, and its new text lands in a `.new` file with the fill-ins
carried. A fill-in's name and purpose are an interface: a purpose changes only when its
meaning does, and a rename keeps the old name in `was`.

## FW-072: A session where `gh pr` is refused merges through `gh api` and one auto-merge script

**Date:** 2026-11-05 · **Status:** Accepted; built by the backlog item
`release-and-next-run-in-a-cloud-session`.

**Decision:** A session where `gh` is refused GitHub's GraphQL interface, such as a
Claude Code cloud session, merges through `gh` as any session does, not through its own
GitHub tools. Commands list, open and read pull requests through `gh api` and the REST
pulls route, on the developer's computer as in the cloud. Setting auto-merge, which
GitHub's REST interface cannot do, goes through `.tropis/scripts/auto-merge.mjs`: it runs
`gh pr merge --auto --squash` with the subject and body, and only on the GraphQL refusal
calls the cloud session's own route, `PUT …/pulls/<n>/ccr/auto_merge`, with the same
subject and body. The session's own GitHub tools are left for waking on a pull
request's activity. `/next` and `/release` are the first commands to follow it.

**Evidence:** The spike `cloud-session-gh-routes`, 2026-11-05, Claude Code 2.1.318 and
`gh` 2.89.0 in a cloud session, Linux x86_64: `POST pulls`, `PATCH pulls/<n>` and
`PUT pulls/<n>/update-branch` reached GitHub, `ccr/auto_merge` set and cleared auto-merge
with its subject and body, and every `gh pr` command answered the GraphQL 403. Its
finding is the spec dated 2026-11-05 on those routes. The claim pull request of this
backlog item, #258, was opened by `POST pulls` and set to merge by `ccr/auto_merge` in a
cloud session, and merged. FW-063's route had inferred those writes refused without
trying them. Source: none in particular.

**Rejected:** Describing the session's own GitHub tools in each command (FW-063's route:
every command would carry a second procedure, and the tool that sets auto-merge takes no
subject or body). Calling the cloud route first (it exists only in the cloud). Falling
back on any refusal of `gh pr merge` (a real refusal on the developer's computer, such as
auto-merge being off for the repository, would be hidden behind a route that is not
there).

**Consequences:** Amends FW-063's "a cloud session merges through its own GitHub tools";
the merge token stays as FW-063 decided. The workflow's paragraph *Where `gh` cannot
write* becomes *Where `gh pr` is refused*. Deleting a branch is still refused there,
and still not needed. The route answered "enabled" for a pull request already merged, so
`main-status.mjs --pull-request` remains what says whether auto-merge is on.

## FW-073: The test tools lock glob and minimatch at their patched majors, and need Node.js 20 or 22 and later

**Date:** 2026-11-05 · **Status:** Accepted; built by the backlog item
`test-tools-take-patched-glob`.

**Decision:** `templates/package.json` overrides glob to `^14.0.3` and minimatch to
`^11.0.4` under Jest, and the lockfile every project installs is regenerated from it.
minimatch 11.0.4 runs on Node.js 20 and on 22 and later, so the prerequisite check asks
for those and Tropis's checks no longer run on Node.js 18.

**Evidence:** The spike `dependabot-alerts-are-assessed`, 2026-11-05: Jest 30.5.2 asks
for glob ^13 and minimatch ^10, each with a moderate advisory fixed only in the next
major, and every project set up from the release inherited both alerts. With the
overrides, `npm audit` reports neither, and the self-check passes. Source: none in
particular.

**Rejected:** Pinning minimatch at 11.0.3, the last release that allows Node.js 18: it
holds the fix, but locks the projects to a release minimatch has already moved past, and
Node.js 18 reached end of life in April 2025; the developer accepted dropping it.
Waiting for Jest to ask for the patched majors itself: every project carries the alerts
until it does. Dismissing the alerts as unreachable: true today, but the dismissal would
have to be repeated on every project's own repository.

**Consequences:** Two more overrides, each with an entry in
`guards/dependency-overrides.test.js` that fails once Jest's own dependency catches up,
which is when to remove it. A project on Node.js 18 sees the setup check refuse it and
must upgrade Node.js before running its checks; the release notes say so.

## FW-074: A pull request's end-to-end stage tests the commit deployed to its environment

**Date:** 2026-11-07 · **Status:** Accepted; built by the backlog item
end-to-end-tests-the-deployed-pull-request. Amends FW-028: only a pull request's own
environment may receive a deploy before every stage has passed.

**Decision:** On a pull request whose branch slot is filled and whose plan runs the
end-to-end stage, that stage runs in its own job, `end-to-end-deployed`, after sanity,
unit and integration passed or were empty and after the branch's environment exists.
Holding the environment's concurrency group, it deploys the head commit with the
slot's deploy and then runs `pipeline/end-to-end.sh` with `TROPIS_ENVIRONMENT` and
`TROPIS_BRANCH`; on failure it uploads `end-to-end-evidence/` for 7 days. `plan
--event` prints `end-to-end-on=environment` or `runner`, so which job runs is decided
in the script, not the workflow. The gate takes that job's result as the stage's, still
holds on its failure, and does not deploy the same commit again. On a push to the main
branch, and where the slot is empty or the script absent, the stages run as before.

**Evidence:** A project whose browser tests need a deployed app could not make them a
required check on a pull request: the end-to-end stage ran beside the others, before
the pull request's deploy, so it tested an older deploy or no environment at all.
Raised by first-adopter's upstream flush.

**Rejected:** Making the existing `end-to-end` job wait for the other stages on every
run (it would slow every push to main and every project without a branch slot);
deciding the job in workflow conditions alone (FW-028 rejected untestable conditions;
the remaining condition only reads the plan and the needed jobs' results); deploying in
one job and testing in another (the concurrency group is per job, so another run could
deploy between them).

**Consequences:** Breaking for a project with both a filled branch slot and
`pipeline/end-to-end.sh`: its pull requests deploy before the end-to-end stage, and
that script can now read the environment it tests. The required check is still the
gate, which needs both end-to-end jobs.

## FW-075: The branch hook judges the repository a command acts on

**Date:** 2026-11-07 · **Status:** Accepted; built by the backlog item
`branch-hook-judges-the-repository-the-command-acts-on`.

**Decision:** The hook that refuses a branch in a main checkout works out the directory
the command acts on — after a leading `cd` or `pushd` joined by `&&`, `;` or a newline,
and git's `-C` — and judges the repository there. The project is the repository the hook
runs in: a command aimed at another repository, such as a flush's clone of the framework,
is let through, and one aimed at the project's own main checkout is refused. Where the
hook cannot tell the directory, it judges the directory it runs in, as before. A
directory that does not exist yet is judged by its nearest existing ancestor.

**Evidence:** first-adopter's flush of 2026-11-07: a flush clones the framework into a
temporary directory and creates its branch there, from a session in the project's main
checkout. The hook judged the project, refused the branch, and printed a worktree command
for the wrong repository, and the flush worked around it with git plumbing. Source: none
in particular.

**Rejected:** Telling a flush to create its branch with `git -C` and leaving the hook as
it was: the hook did not read `-C` either. Running the command's `cd`s for real to find
the directory: a hook must not act. Letting through every command that changes
directory: a `cd` into the main checkout itself would then pass. Refusing any main
checkout the command reaches, other clones included: a flush's clone is a main checkout
of its own repository, and the hook cannot tell it from the project except by being
run in the project.

**Consequences:** Amends FW-040's "a command that `cd`s into a worktree before creating a
branch is judged by where the hook runs": it is judged where it creates the branch, so a
`cd` into a linked worktree or another repository passes, and one into the project's main
checkout is refused with a worktree command that starts by changing to it. A `cd` joined
by `||`, a pipe or `&`, a `cd` to a variable, `cd -` and a bare `cd` still leave the hook
judging its own directory.

## FW-076: A session's prose lands as one pull request, merged by rebase

**Date:** 2026-11-15 · **Status:** Accepted; built by the backlog item
`a-sessions-prose-lands-as-one-pull-request`.
**Amended 2026-12-02** — a flushed group is merged outright by REST, not by `gh pr merge --rebase`; FW-083.
**Amended 2026-12-10** — the session's batch and the developer's word give way to one queue for every session; FW-105.

**Decision:** On a gated main branch, a session collects its prose steps on one branch
of its own, one commit and one push per step, and lands them through one pull request,
opened on the developer's word, that merges by rebase so the main branch keeps one
commit per step. Prose is what `pipeline.mjs plan` says: the framework stage runs and
every other stage is skipped. `auto-merge.mjs <N> --rebase` sets the rebase merge on
both its routes and refuses a pull request that is not prose, asking the same function
the plan command uses. `main-status.mjs --pull-request` does not bring a rebase-merge
pull request up to date: it stops with exit 4 and the session rebases and runs it again.
A session with nobody to give the word, such as a sprint's team member, does not batch.

**Evidence:** first-adopter, where each pull request costs a run on opening, one on
merging and one on the push to its main branch, about 14 billed minutes, and a sitting
of small prose steps paid that once per step; it has worked this way under a rule of its
own since 2026-11-13. The cloud session's auto-merge route accepted `merge_method`
`rebase` there, and after a rebase merge of one commit `merge_commit_sha` named the
commit its main branch moved to (Claude Code 2.1.323, Linux x86_64). In this repository, a rebase merge of two commits through the same route named the
later of them as merge_commit_sha, and the push run was found on it (2026-11-15, Claude
Code 2.1.325, Linux x86_64).
Source: first-adopter's rule, restated; no text copied.

**Rejected:** Waiting until the two backlog items that make a prose pull request
cheaper had shipped, and measuring a week: first-adopter's use already answers whether a
second way to land is worth having. Squash-merging the batch: it would fold several
steps into one commit and one message, and a step could no longer be reverted alone.
Letting `main-status.mjs` rebase and push the branch itself: it makes no local git
change and pushes nothing, and a rebase can conflict, which is the session's to
resolve. Bringing it up to date with the host's update-branch, as for a squash: that
merges the base in, and a rebase merge would carry the merge commit onto `main`, which
nobody has measured. Refusing a rebase only by convention: nothing would stop a code
change landing as several unreviewed commits.

**Consequences:** Two ways to land on a gated main branch, told apart by what the pull
request holds: a plan, and anything that is not prose, as one squash commit; a session's
prose batch as its commits. The maintainer's flushed groups keep their own rebase merge,
which `absorb-flush` runs with `gh pr merge --rebase` and which never passes through
`auto-merge.mjs`. A plan still in a batch is not on `main`, so a dispatch waits for the
batch to land.

## FW-077: The pipeline's own jobs state their token's permissions, and the caller grants them

**Date:** 2026-11-15 · **Status:** Accepted; built by the backlog item
`passed-check-can-ask-the-host`. Amends FW-048.

**Decision:** Only the pipeline's jobs that ask GitHub declare permissions, at job level:
`plan` declares `actions: read`, `contents: read` and `pull-requests: read`, and `host`
declares `contents: read`. No template has a workflow-level block, and no job that runs
the project's stage or deploy scripts has one, since a job that lists permissions has
only those and only the project knows what its scripts need. The caller template grants
the three on its `pipeline` job, because a called workflow's token is bounded by its
caller. When a lookup of `passed` is refused, the `passed:` line is unchanged and the
summary gains a warning alert naming the permission the request needs (`actions: read`,
or `pull-requests: read` for the pull request of a commit); the same text goes to the
job log. A new command, `pipeline.mjs permissions`, reads the workflows that call the
pipeline and says which withholds a permission and what to add. The release notes carry
the step as a required one by hand.

**Context:** The check for code that already passed (FW-048) asks the host for runs. In a
private repository the token's default does not include reading Actions, so first-adopter's
check was refused on every run for days and nothing was skipped, with a green run saying so
only in one summary line. This repository was spared only because it is public, where
reading runs needs no permission.

**Rejected:** A workflow-level block (it would take from the stage and deploy jobs what the
project's scripts need). Declaring nothing and telling projects to change their
repository's default token (it widens every workflow's token, and nothing checks it).
Failing the run when the lookup is refused (FW-048 keeps the lookup from ever failing a
run).

**Consequences:** A project whose caller withholds a permission the template's jobs
declare gets a run that fails at startup until it grants it, which makes the release
breaking. Source: none in particular.

**Amended 2026-11-15** — the host job is gone; its step runs under the plan job's permissions, which include `contents: read`; FW-078.

## FW-078: The pipeline starts no job only to decide, except the gate

**Date:** 2026-11-15 · **Status:** Accepted; built by the backlog item
pipeline-starts-no-job-for-seconds-of-work. Amends FW-028 and FW-037.

**Decision:** The host's gate is asked by the last step of the plan job, not a job of
its own. The step runs after the plan's outputs are written, even when planning
failed, and a red answer fails the plan job and so the run, as the host job did.
Every job that needs the plan reads its outputs under `!cancelled()`, so with a red
host the stages, the gate and the deploy still run and decide as they would otherwise. A closing pull request starts one job, which decides
whether the branch slot is filled and removes the environment if it is; the plan job
does not run. The jobs that touch an environment share one concurrency group per
head branch, `shared` on a push, because the closing job has no plan to name the
environment before it starts. The gate stays a job of its own: the shipped ruleset
requires the check `pipeline / gate`. A stage the plan says is empty or skipped
already started no job, and still does not. The host step runs under the plan job's
token permissions, which FW-077 states and which include the `contents: read` the host
job had.

**Evidence:** GitHub bills each job rounded up to a minute. In first-adopter, 60 runs
over two days billed 651 minutes, 169 of them on jobs that ran 20 seconds or less.
Jobs a run starts, before and after, for a project that fills all five stages and no
branch slot (a stage the plan skips or finds empty starts none either way):

| Run | Before | After |
|---|---|---|
| A push to a pull request changing only prose and framework files | 4 — plan, host, framework, gate | 3 — plan, framework, gate |
| A push to a pull request changing code | 8 — plan, host, framework, sanity, unit, integration, end-to-end, gate | 7 — the same without host |
| A push to the main branch changing code | 9 — the eight above and deploy | 8 — the same without host |
| A closing pull request, branch slot filled | 2 — plan, branch-remove | 1 — branch-remove |
| A closing pull request, branch slot empty | 1 — plan | 1 — branch-remove |

Counted from the template's conditions, not from runs. Whether GitHub hands a failed
job's outputs to the jobs after it was not read in its documentation; actions/runner
issue 2598 (2023) shows a failed job's output reaching a job that ran under
`always()`.

**Rejected:** Folding the gate into the deploy job (the ruleset requires the gate by
name, and the deploy job is skipped on most runs). Letting the host step continue on
error (the run would be green with the host red, which the backlog item forbids).
Keeping the concurrency group on the environment's name (only the plan computes it,
and the closing job would need the plan job to know it).

**Consequences:** If a failed job's outputs ever stop reaching the jobs after it, a
run whose host is red runs no stage and its gate fails: the fault shows, and holds
merges, rather than passing. Two branches whose environment names collide no longer
share a concurrency group; a collision already fails the plan of the open one, so
only the removal of a closed branch's environment can overlap a deploy to it. A
project that owns its pipeline keeps its copy and changes nothing.

**Amended 2026-11-15** — the closing job also decides whether the pull request was prose alone, and removes nothing for one; FW-079.

**Amended 2026-12-05** — the framework checks run in the plan job, and a push whose files passed skips them; FW-090.

## FW-079: A pull request of prose alone gets no environment

**Date:** 2026-11-15 · **Status:** Accepted; built by the backlog item
a-prose-pull-request-gets-no-environment. Amends FW-029: opening a pull request no
longer always creates its environment, and closing one no longer always removes it.
Amends FW-078: its closing job also decides whether the pull request was prose.

**Decision:** A pull request is prose when every file it touches is prose or framework,
the files being those of its net diff and of every commit on it, so a pull request that
added code and took it out again is not prose. With a filled branch slot, `plan --action
<name>` (on a pull request event, with `--before <sha>` on `synchronize`) prints
`prose=yes|no` and `create=run|skipped`. A prose pull request starts no job to create
its environment. Opening or reopening one that is not prose creates it; a push creates it
only when the pull request was prose before that push or cannot be told, as after a force
push, since otherwise the environment exists. Wherever the answer is unknown the plan says
`prose=no`, which is what it did before. `plan --closed --base --head` prints `prose=` as
well, and the one job a closing pull request starts (FW-078) removes no environment for
a prose pull request. `branch create
<branch> --if-open <number>` asks GitHub whether the pull request is still open and
creates nothing, exiting 0, when it is not; when GitHub cannot say it exits 1.

**Evidence:** Under a gated main branch every backlog edit, claim and plan is a pull
request, and with a filled slot each paid a job to create an environment and another to
remove it, none ever deployed. Raised by first-adopter's upstream flush. Source: none in
particular.

**Rejected:** Deciding prose from the net diff alone: a pull request that added and
reverted code would leak its environment. Asking GitHub at close whether the environment
was ever created: the pipeline has no record of it, and `remove.sh` already succeeds on an
absent one. Telling the developer to close and reopen a pull request that gains code: the
criterion this item replaced.

**Consequences:** A closing pull request still starts FW-078's one job, which now
fetches the pull request's history to decide; for a prose pull request it removes
nothing. Not breaking: a project's prose pull requests stop creating and
removing environments, which only saves jobs, and nothing a project wrote changes. A
closed pull request whose head commit GitHub cannot serve still removes its environment.
A pull request force-pushed from code to prose alone keeps its environment when closed;
`branch remove <branch>` run by hand removes it.

`branch-create` asks GitHub but declares no permissions, because it runs `create.sh`;
it reads the pull request with the `pull-requests: read` the caller grants for `plan`
(FW-077), and a caller that withholds it fails the job, saying why.

**Amended 2026-12-05** — a push also creates the environment when GitHub does not show an earlier run's creation finishing; FW-094.

## FW-080: Design feedback on a backlog item that passed its criteria is a new backlog item

**Date:** 2026-12-02 · **Status:** Accepted. Amends the workflow's *When review finds a
defect*.

**Decision:** Once every acceptance criterion of a backlog item under review is met, the
item ships on those criteria. A change of design raised after that, by the review or by
the developer using the item, is captured as a new backlog item, shaped and planned on its
own; the plan the workflow says to dispatch for a design defect is that new item's plan,
not a revision of the running item's. A developer's answer to a design question decides
what the new item does and does not extend the running one. Feedback showing that a
criterion was not in fact met stays a defect of the running item, which does not ship
until it is fixed.

**Evidence:** In an adopting project, feedback on an item that had passed its acceptance
checks was folded into the running item. The workflow said a review turning up design
defects should stop and "dispatch a plan", without saying the plan belonged to a new
backlog item, and was read as "revise this item's plan". Source: none in particular.

**Rejected:** Letting the developer's answer decide whether the running item grows: that
is the reading the old text allowed, and it leaves the grown part with no criteria, and
the plan, review record and squash commit describing something other than what landed.
Holding the item until the feedback is built: an item that met its criteria would wait on
work nobody had shaped.

**Consequences:** Not breaking: a project changes nothing by hand. Design feedback after a
passed check now costs a backlog item and its own plan, and the passed item merges sooner.

## FW-081: CI publishes the board to a branch anyone with repository access can open

**Date:** 2026-12-02 · **Status:** Accepted. Amends FW-017.

**Decision:** On every push to the default branch, `publish-board.mjs` builds the
board from that commit and pushes it to the branch `tropis/board` on `origin` with
git alone: the page as `index.html`, a short Markdown landing page as `README.md`
(the commit and time it was built from, the totals, what is in flight and what is
next, and how to download the page), and one line of totals appended to
`history.jsonl`. On GitHub, the shipped workflow `tropis-board.yml` runs it with
write access to the repository's contents only; any other host's CI can call the
same script. The host shows the landing page on opening the branch. The main branch
and its gate are untouched, and the page stays local and uncommitted on every other
branch. Amended by FW-082. Amended by FW-085.

**Rejected:** GitHub Pages: on a private repository the site is public outside
Enterprise Cloud, and it is GitHub's alone. HTML committed to a branch without a
landing page: hosts show it as source. Hosting behind a login of its own: a second
set of permissions to keep. A viewer Tropis hosts that reads the branch through the
host's API with the viewer's login: a service Tropis would run, kept for later if
the download proves a nuisance. Markdown pages per band and per backlog item: the
downloaded page does all of it.

**Consequences:** FW-017 rejected a hosted page for being tied to one agent tool and
one project's address; a branch the host renders is neither. The landing page is
readable on a phone; the full board needs the download. A project whose CI is not
GitHub Actions calls the script from its own CI with write access to push a branch.
The history file gives later work, such as coverage over time, a place to append
to.

## FW-082: The board shows coverage at each test level, read from what the project measures

**Date:** 2026-12-02 · **Status:** Accepted. Amends FW-081.

**Decision:** The published board shows test coverage at five levels: the four stages
that run tests, `sanity`, `unit`, `integration` and `end-to-end`, and `by hand`, the
verification log. The scheduled watch of outside services runs outside the pipeline and
has no level. For each stage level it shows the share of lines run, from an LCOV report
the stage script writes at `coverage/<stage>/lcov.info`; a level with no report, or a
report with no lines, reads not measured, never 0%. Each stage job keeps the report as
the artifact `tropis-coverage-<stage>`, and on a push to the default branch
`coverage-reports.mjs` takes, per level, the newest one from a commit whose code is the
published commit's: the same commit, or one that differs from it only in prose and
framework files, which is the pull request's head for a squash-merged branch whose stages
the main branch's run skipped as passed. The publisher reads a folder and knows nothing of
GitHub, so another host's CI fills the folder its own way. For every level it shows how
many acceptance criteria of `building` and `shipped` backlog items the level covers: a
test names a criterion with a comment of the form
`covers <level>: <backlog id>#<criterion number>`, several separated by commas, numbers
counting from 1; the by-hand level is the criteria the verification log's passed entries
close. A criterion nothing covers is a gap. Each history line gains a `coverage` key with
the figures, and the landing page shows each beside the one the history last recorded.
A fourth file on the branch, `coverage.md`, lists every counted criterion with its levels
or as a gap. The project's catalog guard refuses a tag naming an id the catalog lacks or
a criterion number past the item's criteria. Amended by FW-084. Amended by FW-085.

**Rejected:** Tropis running a coverage tool: it measures nothing itself (FW-005), and
every stack has its own tool that writes LCOV. A tag without a level, or levels told by
path: nothing in a project says which level a file belongs to without a configuration
file of its own, and the tag beside the test is where a reader looks. Stage jobs writing
to the board branch: a pull request's code is not the main branch's. Fresh-agent checks as
a level: they are recorded in commit bodies and check framework text, not a backlog
item's criteria. A merge gate on any figure. The figures inside `index.html`: the landing
page and `coverage.md` are what the host renders.

**Consequences:** A level reads not measured until its stage script writes a report. A
push to the main branch whose own run measures, rather than one skipped as passed, is
published before that run ends, and shows the newest earlier report of the same code, or
none. Tags name criteria by number, so reordering an item's criteria moves what its tags
name, and the guard catches only a number past the end. Ideas and shaped items count no
criteria: an idea has none, and a shaped item is not built.

## FW-083: The maintainer absorbs a flush through gh api, and merges a group outright

**Date:** 2026-12-02 · **Status:** Accepted; built by the backlog item
`absorb-flush-runs-in-a-cloud-session`. Amends FW-076.

**Decision:** `/absorb-flush` talks to GitHub only through `gh api` and `gh run`, so it
runs the same from the maintainer's computer and from a Claude Code cloud session. Its
preflight asks GitHub who is signed in and whether that account may push, instead of
`gh auth status`. A small script lists the open pull requests and their files through
REST, page by page, in the shape the listing script reads. A group's pull request opens
under the merge token and is merged outright, after the maintainer's yes, by
`PUT pulls/<number>/merge` with `merge_method=rebase`; the token is released once the
run on the main branch has reported. The flush's branches on this repository are deleted
after the maintainer's yes, and where the session cannot delete them it prints one
`git push origin --delete` naming them all.

**Context:** Two sittings absorbed a flush from a cloud session, on 2026-11-05 and
2026-11-14, and each replaced every `gh pr` call by hand: a cloud session's proxy refuses
GitHub's GraphQL interface, which every `gh pr` command uses, while `gh auth status`
reports the token invalid although REST calls succeed. The second opened its pull
request without the merge token, which the command never named, and could not delete a
branch by either route. The finding of `first-cloud-flush-is-tried` measured the outright
merge and the close passing the proxy.

**Alternatives considered:** `auto-merge.mjs --rebase`: it refuses a pull request that
is not prose, and a flushed group is not; widening it would put a second definition of
what may land by rebase into a shared script, for a command that never ships. Describing
the session's own GitHub tools in the command: two texts to keep true, where one works
in both places.

**Consequences:** FW-076's sentence that absorb runs `gh pr merge --rebase` no longer
holds; the group still lands by rebase and still never passes through `auto-merge.mjs`.
A merge refused because the branch fell behind is rebased and pushed by the session, as
a prose batch is.

## FW-084: Line and branch coverage is the test tool's own report, kept on the run

**Date:** 2026-12-03 · **Status:** Accepted; built by the backlog item
`coverage-report-comes-from-the-test-tool`. Amends FW-082.

**Decision:** A stage script that measures writes its test tool's report into
`coverage/<stage>/`: `lcov.info`, and whatever else the tool writes there, its HTML
report included. Each stage job of the pipeline keeps the whole folder as the run's
artifact `tropis-coverage-<stage>`, uploading nothing when there is none, and
`coverage-summary.mjs <stage>` writes a per-file table on the run's summary page: one row
per `SF` record, lines and branches as the record's own `LF`/`LH` and `BRF`/`BRH` give
them, least covered first, and no totals. After a local run the same command prints the
same table, and `coverage/` is ignored by git. Tropis reads only `lcov.info`, and only to
transcribe it. The board keeps the acceptance criteria each level covers and drops the
share of lines: each history line's `coverage.levels` holds `{ criteria }` per level, and
the coverage section says each stage's line and branch report is its run's artifact.
`publish-board.mjs --coverage`, the LCOV reading in `coverage.js`,
`coverage-reports.mjs`, and the board workflow's fetch step and `actions: read` go. This
repository's unit stage measures, from Jest's own coverage of the conformance clean
baseline, the one run that loads every guard against a clean project:
`check-conformance.sh` adds Jest's coverage options to that run when `COVERAGE` names a
folder. Guards that run scripts as child processes do not show in it; that is what Jest
reports, and it stays as reported.

**Context:** The developer raised it on 2026-12-03 as design feedback on the shipped
`test-coverage-per-level-on-the-board` (FW-080): a share of lines summed by Tropis says
less than every test tool's own report already does, per file and with branches, and
the board then needed read access to the pipeline's artifacts to show it.

**Rejected:** Tropis summing a share of lines: it counts nothing (FW-005), and a sum
hides the files it is made of. A pull request comment with the table: every pipeline job
reads only, and writing to pull requests would widen that. GitHub Pages and a hosted
coverage service: another place to publish to and another account, for what the run
already keeps.

**Consequences:** The board's history lines written before keep `lines`, which nothing
reads. A project's stage script that wrote only `lcov.info` keeps working and gains the
summary. The HTML report appears only when the tool writes one into the folder.
`coverage-reports.mjs` is removed from a project on update when the project left it
unchanged.

## FW-085: The backlog board is a Markdown file on the main branch

**Date:** 2026-12-03 · **Status:** Accepted; built by the backlog item
`board-is-a-markdown-file-on-main`. Amends FW-017, FW-081 and FW-082.

**Decision:** The board build also writes `docs/backlog-board/BOARD.md`, a generated
GitHub-flavoured Markdown file committed on the main branch: every open backlog item
under its band, A to D, each expanding in place (`<details>`) to its verdict, its value
and effort points with their reasons, what it is worth, and its acceptance criteria with
the test levels whose covers tags or passed verification-log entries cover each; then
the closed items, each expanding to its criteria alone. The file holds no date, clock or
folder name, so it is a function of committed content: built twice from one commit, in
any folder on any day, it is the same byte for byte. A `pre-commit` hook, written by the
framework package's install, rebuilds it from the working tree and stages it, so the
commit that changes the backlog carries it; the hooks after a commit, merge, checkout or
rebase rebuild only the local page, docs/backlog-board/index.html, which stays
uncommitted. A project guard, `board-file`, fails while the file does not match a fresh
build and names `npm --prefix .tropis run board`. The branch `tropis/board`, its
publisher `publish-board.mjs`, the workflow `tropis-board.yml` and the branch's
`history.jsonl` go. The board shows no share of lines run.

**Rejected:** The branch and its CI publisher (FW-081): a second place to look, and a
page a reader had to download. GitHub Pages: on a private repository the site is public
outside Enterprise Cloud, and it is GitHub's alone. A commit by CI to the main branch: a
gated main branch refuses it. Rebuilding the file after the commit: it leaves the tree
dirty until the next commit.

**Consequences:** Git history is the board's history. A merge or rebase conflict in the
file is resolved by rebuilding it, and plans that touch it are not counted as overlapping.
A commit made without the hook leaves the file stale, and the project's checks say so.
Line coverage leaves the board for the test tool's own report. An update removes the
publisher and its workflow from a project that had not changed them; the branch
`tropis/board` stays on `origin` until someone deletes it.

## FW-086: The merge token goes to the session that has waited longest

**Date:** 2026-12-03 · **Status:** Accepted; built by the backlog item
`merge-token-goes-to-the-longest-waiter`. Amends FW-063.

**Decision:** The token's commit also carries a line of waiters, one
`waiting: <time> <name>` per session, in the order they first asked. A take that
cannot have the token joins the line or keeps its place in it; a free token goes only
to the first name; a name that has not asked for 45 minutes leaves it. The line is
written with the same lease as the holder, so the token stays git alone. A hold skips
the line, and release and break keep it.

**Context:** In the sprint of 2026-12-02 the token went to whichever session asked
first once it was free. Cloud sessions, which must wait with `--once` and a 30-minute
wake, lost it every time to sessions asking every 30 seconds; two finished items
waited 2.5 and 4 hours to merge.

**Alternatives considered:** a shorter wake for cloud sessions: still a race, and
about twelve turns an hour per waiter. Forbidding the 30-second take: a rule that
differs by where a session runs. A handover message from the releasing session to the
next: only cloud sessions can receive one, and it needs a line anyway.

**Consequences:** When the first in line asks only every 30 minutes, a released token
can sit free for up to that long. A waiter pushes to the token's branch when it joins
and at most every 10 minutes after, so the branch gains commits while the token is
held. `/next` shows the line after the holder.

## FW-087: A branch's environment is swept when its pull request closed without a run

**Date:** 2026-12-03 · **Status:** Accepted; built by the backlog item
`sweep-closed-pull-request-environments`. Amends FW-029.

**Decision:** A project may add `pipeline/branch/list.sh`, which prints the name of
each environment that exists. `node .tropis/scripts/pipeline.mjs branch sweep` then
removes, through `remove.sh`, each listed environment that a closed pull request of
the repository names and no open one does. It keeps a permanent name, one no pull
request names, and one whose pull request closed less than an hour ago, which that
pull request's own run removes. The pipeline sweeps on every push to the main branch,
where a failed sweep does not turn the run red, and on a schedule and by hand where
the calling workflow lists those triggers, as the caller template does. `plan` and
`gate` run only for a push or a pull request's event other than its close.
`branch-remove` still removes an environment when its pull request closes; the sweep
is the net under it.

**Context:** GitHub starts no `pull_request` workflow for a pull request in merge
conflict, the `closed` action included, so a pull request closed while in conflict
never ran `branch-remove` and its environment stayed. On 2026-12-03 a project that
fills `pipeline/branch/` closed a pull request whose merge state was `dirty`: no run
started, and its test build stayed installed on the project's test site, visible to
the people using it.

**Alternatives considered:** handling `closed` under `pull_request_target`, which
GitHub runs whatever the conflict state: it is blocked by default in public
repositories from 2026-12-02, it runs with the repository's secrets on events a fork
can cause, and it fixes only this one cause. Refusing to close a pull request in
conflict: nothing on GitHub can enforce it. The sweep also covers a lost event and a
removal that failed.

**Consequences:** A project benefits only once it adds `list.sh`. A project set up
before this adds the `schedule` and `workflow_dispatch` triggers to its own
`.github/workflows/pipeline.yml` by hand. The sweep asks GitHub for at most 1,000
closed pull requests, so an environment whose pull request is older than that is kept
as named by none.

## FW-088: A push starts the sweep only where the project lists its environments

**Date:** 2026-12-04 · **Status:** Accepted; built by the backlog item
`sweep-starts-no-job-without-a-branch-slot`. Amends FW-087.

**Decision:** The `plan` job reports whether the pushed commit has
`pipeline/branch/list.sh`, and `branch-sweep` needs `plan` and starts on a push only
when it does. A scheduled run and a run started by hand, where `plan` does not run,
start the sweep as before.

**Context:** FW-087 started the sweep on every push to the main branch. In a project
without `list.sh` it removes nothing, and on a private repository each such job is a
billed runner minute on every merge. A job's `if` cannot test whether a file exists,
so a job that has the checkout reports it.

**Alternatives considered:** folding the sweep into `gate` or `deploy`, which already
run on a push: `gate` is the required check, which a failed sweep must not turn red,
`deploy` runs only when the gate says so, and both would take secrets they do not
otherwise need. A `sweep=` line from `pipeline.mjs plan`, whose output decides stages
from a diff and is read line by line by the gate. Gating scheduled and by-hand runs
too, which cost one job a day or one asked for.

**Consequences:** On a push the sweep starts once `plan` has finished, not beside it. A
project that adds `list.sh` sweeps from the first push that carries it.

## FW-089: A backlog item's move to shipped lands in its plan's own pull request

**Date:** 2026-12-04 · **Status:** Accepted. Raised by first-adopter's upstream flush.

**Decision:** The reviewing session commits the backlog item's move to `shipped`, with
its `modules`, on the plan's branch beside the review record, before it sets the pull
request to merge. The move lands in the squash, and the token is released once the wait
for the main branch has reported on the plan's pull request. A move that has to wait for
something only the main branch can show goes in the session's prose batch, or, with
nobody to give the word, in a pull request of its own as before.

**Context:** The workflow kept the merge token for "a follow-up pull request straight
after, such as a move to shipped". On a gated main branch each such pull request starts
its own pipeline runs, when it opens, when it merges and on the push to the main branch,
and adds a wait for the main branch, for a change of a few lines. Measured in one gated
project: a prose pull request billed about 7 to 11 CI minutes of short jobs, plus the
wait.

**Alternatives considered:** the follow-up pull request, kept for the separation it
gives between the merge and the move: it costs its own runs and its own wait, and
between the two merges the backlog on the main branch says the item is still building
after its code has landed.

**Consequences:** The merge and the move become true together, which is what "building
to shipped when its plan merges" asks, and a pull request that never merges moved
nothing. Waits that read the backlog on the main branch, the merges-after wait and the
sprint status, see the item ship at the merge itself. The status-transition line in the
catalogs rule says where the move is committed.

## FW-090: The plan job runs the framework checks, and a merge that already passed skips them

**Date:** 2026-12-05 · **Status:** Accepted; built by the backlog item
deciding-and-framework-checks-share-one-job. Amends FW-048 and FW-078.

**Decision:** The pipeline's `framework` job goes. Its two commands, `npm --prefix
.tropis ci` and `pipeline.mjs run framework`, become one step of the `plan` job, between
planning and asking the host, run when the plan says `framework=run`. The plan job
exposes that step's outcome as `framework-result`, and keys its npm cache on
`.tropis/package-lock.json`. The stages, `end-to-end-deployed` and the gate need `plan`
alone, and a stage starts when `framework-result` is `success` or the plan says
`framework=skipped`. `pipeline.mjs plan --event push --passed <commit>` also plans
`framework` as skipped when the two-dot diff from `<commit>` to the head is empty: the
tree is exactly the one the green run tested, framework files and prose included. A
non-empty diff, even of prose alone, runs the framework checks, and on a pull request
event they always run. Deploy to staging keeps its own `framework` job calling
`tropis-framework-checks.yml`, unchanged. The gate keeps its name, its job and its
meaning: it is the required check `pipeline / gate`.

**Evidence:** GitHub bills each job rounded up to a minute, and the decision and the
framework checks cost two billed minutes and two runner starts before any stage, though
the plan job already had a full-history checkout and Node. Jobs a run starts, before and
after, for a project that fills all five stages and no branch slot, counted from the
template's conditions, not from runs:

| Run | Before | After |
|---|---|---|
| A push to a pull request changing only prose and framework files | 3 — plan, framework, gate | 2 — plan, gate |
| A push to a pull request changing code | 7 — plan, framework, sanity, unit, integration, end-to-end, gate | 6 — the same without framework |
| A push to a pull request whose code already passed | 3 — plan, framework, gate | 2 — plan, gate |
| A push to the main branch changing code that did not pass on a pull request | 8 — the seven above and deploy | 7 — the same without framework |
| A push to the main branch whose files passed on its pull request | 4 — plan, framework, gate, deploy | 3 — plan without the framework checks, gate, deploy |
| A closing pull request | 1 — branch-remove | 1 — branch-remove |
| Deploy to staging | 6 — framework, four stages, deploy | 6 — unchanged |

**Rejected:** Folding the gate into the plan job on a push (the ruleset requires
`pipeline / gate` on pull requests, and `pipeline.mjs passed` finds a green run by a job
named `gate`; a push run without one would change what `main-status.mjs` and the passed
lookup read). Skipping the framework checks on the push for a diff of prose alone (they
read prose, so a prose difference can turn them red). Skipping them on a pull request
whose tree already passed (their plan and review-record checks read `origin/main`, which
may have moved since the green run). Running them as a separate step in each stage job
(that pays for them four times).

**Consequences:** A framework check that can fail only once the change is on the main
branch, as the review-record check found a plan merged without its record, no longer
turns the push run red when the tree is identical to the green pull request head; it
shows on the next run that checks the framework, on any pull request. The plan job runs
longer by the framework checks, and a host that is not gated and a failing framework
check now both show as the plan job failing, each named in its step. A project that owns
its pipeline keeps its copy and changes nothing. Whether this holds on GitHub shows only
in real runs once a release is installed.

## FW-091: A holder waiting for the main branch's run on its merge is not stale

**Date:** 2026-12-05 · **Status:** Accepted; built by the backlog item
`token-holder-waiting-for-main-is-not-stale`. Amends FW-049.

**Decision:** Where `origin` is on GitHub and a branch holder would otherwise be
stale, the token asks whether a pull request from that branch merged at or after the
take and the push run of the pipeline on its merge commit has not completed. If so,
the holder is not stale. A merge whose run is not listed yet counts as pending for 30
minutes after the merge. Where `origin` is not on GitHub, or either read fails, the
holder is judged as before.

**Context:** The merge sequence has the holder keep the token until the wait for the
main branch has reported. By then the repository has deleted the merged branch, so
the holder showed no open pull request and no push, and after 30 minutes every
waiting session stopped on a stale line that only the developer could clear.

**Alternatives considered:** a longer stale time, which delays finding a holder that
really was abandoned and fits no particular pipeline; releasing at merge, which lets
the next pull request merge onto a main branch about to turn red; and counting a
failed read as pending, under which a holder whose runs cannot be read never turns
stale.

**Consequences:** Only the 100 most recently updated closed pull requests are read,
enough for a merge within the stale time. A run re-run by hand on the merge commit is
pending again while it runs.

## FW-092: Pipeline cost is measured per merged pull request by one command

**Date:** 2026-12-05 · **Status:** Accepted. Raised by first-adopter's upstream flush.

**Decision:** `ci-minutes.mjs <from> <to>` counts the billed minutes of every workflow
run created in a window of dates, each job rounded up to a whole minute, and divides
them by the pull requests into the default branch whose `merged_at` falls in the same
window, split by workflow and by job. Every run counts: pull request runs, pushes to
the main branch, closes, schedules and runs started by hand. `--compare` puts a second
window beside the first. It reads GitHub's REST lists page by page through `gh`, runs
one day at a time, and tries each call three times.

**Context:** Every saving argued for the pipeline so far (FW-076, FW-078, FW-088,
FW-089 and four flush entries) rested on minutes someone counted by hand, each time
re-deriving how GitHub rounds and what to count. FW-078's evidence was that in
first-adopter 60 runs over two days billed 651 minutes, 169 of them on jobs that ran
20 seconds or less. Dividing the window's minutes by the pull requests merged in it is
the cost of landing work, the runs of pull requests that never merged included.

**Alternatives considered:**

- Attributing each run to a pull request, by the run's `pull_requests`, its head
  branch or its merge commit. A run from a fork carries no `pull_requests`, a push run
  on the main branch names a commit rather than a pull request, a branch name can be
  reused, and a scheduled run belongs to none: each rule would need its own exception
  and would still leave runs unattributed.
- GitHub's billing endpoints. They need an owner's admin scope that an agent's `gh`
  usually lacks, report a whole account rather than a repository, and give nothing on
  a public repository, the one case the output must label.
- The search API for merged pull requests. It is limited to 30 requests a minute and
  1,000 results; the pulls list read page by page has neither limit.
- Applying the runner multipliers, 2 for Windows and 10 for macOS. Each job's time is
  counted rounded up, as on a Linux runner, and the output and the operator guide say
  so; a project on other runners can ask for them as a backlog item.

**Consequences:** A saving can be argued from one command's output, before and after a
change. On a public repository the figures are what the runs would bill on a private
one, and the output says so. A window of many days with many runs asks GitHub once per
day and once per run, up to eight runs at a time.

## FW-093: The update check runs the project's own stages, and a release is tried on this repository first

**Date:** 2026-12-05 · **Status:** Accepted.

**Decision:** The update check runs the project's own pipeline stage scripts that need
no running instance: `pipeline/framework.sh`, then `sanity.sh`, `unit.sh` and
`integration.sh`, whichever exist, each with `bash` from the scratch copy's root, once on
the version the project holds and once with the release taken. It never runs end-to-end
or deploy, and says so where an end-to-end script exists. It runs the scripts directly
rather than through the pipeline's own runner, so the same command runs on both sides
whatever the held release's runner offers. The take is committed in the scratch copy
before anything runs on it, since a stage may read committed content only; that commit
is the scratch copy's alone, and the project is never written. A stage counts against
the release only when it passed on the held version, or did not exist there: one already
failing is reported and not counted, as the suite's already-failing tests are. In this
repository, `/release` tags the commit about to be released `vX.Y.Z-rc.N`, pushes the
tag, runs that tag's update check against this repository at the same commit, and writes
the result to the verification log, before the notes commit. A candidate tag is not a
release, since the framework ignores every tag that is not `vX.Y.Z`, so the agent makes
it; each try takes the next free number, and the tag stays as the record of what was
tried.

**Context:** On 2026-10-25, taking v0.4.2 into this repository, the update check said
safe because the installed checks passed in its scratch copy, and this repository's own
self-check then failed on the result: the check ran only the installed suite, and the
failure came from lines the take wrote into `.gitattributes`. On 2026-11-03 the update
check was tried from a scratch clone tagged `v0.9.0-rc.1` against this repository: it
took the tag on its `HEAD`, gave a verdict and ran 159 checks, with no code change.

**Alternatives considered:** running the stages through the pipeline's runner (rejected:
the framework stage would run the installed suite a second time, and the held release's
runner would decide what runs); running end-to-end too (rejected: it needs a running
instance and may write to a deployed one); an untagged try (rejected on 2026-11-03: it
needs a code change, and leaves no lasting name for the commit tried); a sandbox project
deployed from `main`, or an environment per pull request (rejected while shaping: both
are synthetic and need someone to keep them up, and a real adopter beats them).

**Consequences:** A release that breaks a project's own checks is caught by the update
check, which now takes as long as those stages take in CI. Every release of Tropis has
first been through that check on this repository, and the release commit differs from
the candidate tried only by the notes and the verification log. Each try leaves a
`v*-rc.N` tag that cannot be deleted here.

## FW-094: A push to a pull request cancels the run it replaces

**Date:** 2026-12-05 · **Status:** Accepted; built by the backlog item
a-superseded-pull-request-run-is-cancelled. Amends FW-079: a push also creates the
environment when an earlier run's creation may have been cancelled.

**Decision:** The pipeline's caller, `templates/pipeline-caller.yml` and so each
project's `.github/workflows/pipeline.yml`, carries a workflow-level `concurrency`
block. A pull request's `synchronize` event joins the group
`<workflow>-pull-request-<number>` with `cancel-in-progress: true`, so it cancels that
pull request's run in progress for an earlier push, and only that. Every other event
(opening, reopening and closing a pull request, a push to the main branch, the schedule
and a run by hand) gets a group keyed on `github.run_id`, which no other run shares, so
it is never cancelled, never waits and cancels nothing: two runs in one group replace
each other while pending whatever `cancel-in-progress` says, and a group of one cannot.
Deleting the block turns the cancel off, and its comment says so and points at the
tests rule's bullet on keeping a suite's record of what it wrote off the runner. The
gate keeps `always()`: a cancelled run's gate fails on a commit that is no longer the
pull request's head, and holds nothing.

A cancel can cut short the creation of the environment, during `plan` or during
`branch-create`, and FW-079's rule would then never create it, since the pull request
was not prose before the next push. So `pipeline.mjs cancelled-create --branch <ref>
--repository <owner/name>` walks the branch's earlier pull request runs of the same
workflow, newest first, the current run excluded: a run whose `branch-create`
succeeded answers no; a run cancelled or not completed says nothing and the next older
one is asked; any other completed run answers no; no run left answers yes. Where GitHub
cannot answer it answers yes and warns, naming `actions: read`, since `create.sh` must
succeed when run again. On `synchronize` the plan step passes `plan
--cancelled-create` on yes, and `createDecision` then creates the environment.

**Context:** Every push to an open pull request starts a full run, and the run for the
push before it carried on to the end, end-to-end stage included, though its result no
longer decides anything: the host's required check is read on the pull request's head
commit, which only the newest run tests. On a busy pull request most of the minutes
went to superseded runs. The first adopter built a cancel in its own caller on
2026-11-09; a second project set up from Tropis ran every superseded run to its end.

**Alternatives considered:** A `concurrency` block in the called workflow,
`tropis-pipeline.yml`: it would reach every project on update, but the switch would sit
in a file the project does not own, so a project whose stage cannot survive a cancel
would have to copy the whole pipeline to turn it off; and whether a workflow-level block
in a called workflow governs the caller's run was not settled. One group for every
event of a pull request, cancelling only on `synchronize`: closing would wait behind a
running push's run, and a pending opening or closing run would be replaced by a newer
one. The gate on `!cancelled()`: it would skip the gate in a run cancelled by hand on
the newest commit, and GitHub reports a skipped required job as passing, so auto-merge
would merge untested code. Creating the environment on every push of a pull request
that is not prose: one job per push, undoing FW-079's saving. Looking only at the
previous run's `branch-create`: a run cancelled during `plan` has no `branch-create`
result, and its successor would still skip.

**Consequences:** The caller is the project's, and `/update` never rewrites an existing
one: a project set up before this adds the block by hand, as the release notes say, and
new projects get it from the template. A cancelled run still runs its gate, for about a
minute. A stage cancelled mid-run gets no teardown, which the tests rule already
covers. Hosts other than GitHub get no cancel.

## FW-095: A job restores what pipeline/install.sh installed and skips the install

**Date:** 2026-12-05 · **Status:** Accepted; built by the backlog item
`stage-jobs-restore-installed-packages`.

**Decision:** A project puts its install in `pipeline/install.sh`. `pipeline.mjs` runs it
once per job, before the first project script, unless `TROPIS_PACKAGES_READY` is
`true`. Each job of the shipped workflows that runs a project script restores, with
`actions/cache` and no restore keys, the `node_modules` beside each committed npm lock
file outside `.tropis/` and each path in `pipeline/keep.txt`, under a key of the runner,
the image, the exact Node version and a hash of `install.sh`, the lock files, `keep.txt`
and the version files it names; an exact hit sets `TROPIS_PACKAGES_READY`.

**Context:** The npm download cache (`stage-jobs-restore-npm-from-a-cache`) saves the
fetch but not the install, which still takes most of a minute in each stage job of each
code run. The install was the stage scripts' own business, and a stage that runs
`npm ci` deletes `node_modules` first, so restoring it alone would save nothing: the
framework has to know where the install is, to skip it.

**Alternatives considered:** a variable the stage scripts read to decide whether to
install, which leaves every project to write the same condition into every script and
runs the install inside the stage's own time; restoring with restore keys and running the
install anyway, which `npm ci` turns back into a full install; a separate install step in
each job, which the developer's local run of a stage would not have; keeping
`node_modules` without `install.sh` in the key, which would keep a stale install when the
commands change but the lock files do not.

**Consequences:** A project gains nothing until it moves its install into
`pipeline/install.sh`, and a project that does not runs as before. Locally, a stage runs
`install.sh` first. A failed job saves nothing, and concurrent jobs that miss each
install and race to save one entry, of which the first wins. The image is in the key,
so a runner image upgrade installs once more.

## FW-096: On a pull request the review-record check exempts no plan

**Date:** 2026-12-05 · **Status:** Accepted; built by the backlog item
`review-record-check-fails-on-the-pull-request`. Amends FW-090's consequences.

**Decision:** When the framework checks run on a pull request event
(`GITHUB_EVENT_NAME=pull_request`), the review-record check requires a review record
of every plan that carries a handover report, including one executed on that pull
request's branch. Run anywhere else, it exempts a plan whose handover is not on
`origin/main`, as before. The check's logic lives in `.tropis/scripts/review-records.js`.

**Context:** The exemption keeps an executor's suite green between its handover and
the reviewer's record. It meant a missing record could fail only once the plan was on
the main branch, and FW-090 stopped the push to the main branch running the
framework checks on a tree that already passed, so the first run to fail was a later,
unrelated pull request.

**Alternatives considered:** checking only the plans the pull request changes, which
gives the same outcome at the cost of a diff; a flag on `pipeline.mjs run framework`,
which would reach the guard only as an environment variable GitHub already sets; and
running the framework checks again on the push to the main branch, which undoes
FW-090 and still blames the change only after it landed.

**Consequences:** Under parent review a pull request opened before its review record
is written shows this check red until the record lands, with a line naming the plan.
A host other than GitHub Actions that does not set `GITHUB_EVENT_NAME` keeps the old
behaviour.

## FW-097: A draft pull request takes the merge token when it is marked ready

**Date:** 2026-12-10 · **Status:** Accepted; built by the backlog item
`draft-pull-request-takes-the-token-when-ready`.

**Decision:** The merge token is for a pull request about to merge. A pull request
opened as a draft holds none while it is a draft; when it is ready, the session takes
the token, rebases once on `origin/main`, re-runs the merge criteria, pushes, waits for
the run that push started to finish green, marks it ready, sets it to merge itself and
waits for the main branch. The caller template starts a run on `ready_for_review`, and
that run asks for code that already passed as a push's run does, so it skips sanity,
unit, integration, the end-to-end stage and the deploy when the head commit passed
already. The framework checks still run, as on every pull request run.

**Context:** A pull request opened as a draft to prove a test on its own environment
held the token for as long as the proving took, and every other session waited. The
caller listed no `ready_for_review`, so marking a draft ready started no run, and the
check for code that already passed read only `synchronize`, so such a run would have
repeated sanity, unit, integration and the deploy.

**Alternatives considered:** starting no run on `ready_for_review` and letting the
draft's last green run stand as the required check, which would let a project whose
caller skips stages on drafts merge them unchecked; giving `ready_for_review` the
concurrency group of a push, though it is not a push and replaces nothing in progress;
and a rule for `ready_for_review` in `createDecision`, whose existing answer of
`skipped` for any action other than opening, reopening and a push is already right.

**Consequences:** The caller is the project's and `/update` never rewrites it, so a
project set up before this adds `ready_for_review` to its caller's `types` by hand; the
release notes say so. Until it does, marking a draft ready starts no run.

## FW-098: A stage that shares a resource takes turns under a lock on origin

**Context:** A stage that uses something every run shares, one test account or one site,
fails at random when two pull requests run at once. A job `concurrency` group does not
serialize them: GitHub keeps one running and one pending job per group and cancels the
older pending one, so a third run cancels the second's job. One project built a lock on
the merge token's pattern and later stopped billing the wait.

**Decision:** `stage-lock.mjs run <name> -- <command>` runs the command under the branch
`tropis/stage-lock/<name>` on `origin`, written only by lease pushes of commits on the
empty tree, as the merge token is. The holder records a heartbeat every minute, and a
waiter breaks a lock whose heartbeat is five minutes old, because a cancelled job's
scripts are killed without cleanup. A run that cannot have the lock within a set wait,
two minutes by default, fails and lists its run on the lock, and the release re-runs the
failed jobs of the listed runs. A wrapper rather than take and release commands, so the
heartbeat lives exactly as long as the command. The shipped workflows grant nothing
more: a project that locks a stage grants `contents: write` and `actions: write` itself.

**Rejected:** a `concurrency` group, which cancels instead of queueing; waiting on the
runner until the lock frees, which bills every minute of the wait; a lock that expires
after a fixed time, which a long test outlives; granting write permissions in the
shipped caller, which every stage of every project would then hold.

**Consequences:** A run that gives up pays one job's setup again when re-run. A re-run
GitHub refuses, because the listed run is still in progress or the token lacks
`actions: write`, stays listed for the next release, so a run can wait for the next use
of the lock. A holder that dies leaves the lock for up to five minutes.

## FW-099: A test a plan edits is marked, and the check holds claimed plans

**Date:** 2026-12-10 · **Status:** Accepted; built by the backlog item
`a-changed-test-says-why`.

**Decision:** A plan marks each existing test it edits in the first thing of its File
Structure row's Change cell, in bold: `**adapts**`, `**changes**` or `**deletes**`. Which
paths exist is read from `git ls-tree -r --name-only origin/main` in the project root;
where that fails, the unmarked check is skipped and the reasons of marked rows are still
checked. `dispatch.mjs` refuses on any test-mark error for any plan, and
`plan-dispatchable.test.js` checks test marks only on a plan a `building` item lists in
its `refs`.

**Context:** A test edited in the same diff as the code it checks passes because it was
edited to, so a regression can pass review by loosening the test that would have caught
it. Nothing made a plan say which tests it touches or why an expectation may move.

**Alternatives considered:** a plain-word mark, which older plans' Change cells already
begin with in prose ("changes the check"); refusing when the main branch cannot be read,
which turns red every plan that creates a test in an export; and the guard checking every
unexecuted plan, which would turn red abandoned plans and an adopter's old unexecuted
plans on update, none of which anyone will run.

**Consequences:** A plan already in `building` when a project updates must add the marks
before its checks pass. In an export without git the unmarked check does not run and the
pure cases carry it. A project whose tests live where the usual names do not show it
lists their globs under `testPatterns` in `.tropis/project.json`.

## FW-100: One end-to-end test runs by hand on a pull request's environment

**Date:** 2026-12-10 · **Status:** Accepted; built by the backlog item
one-end-to-end-spec-runs-on-a-deployed-environment.

**Decision:** Tropis ships `tropis-one-test.yml`, called by the project's
`one-test.yml`, which a person starts on a branch with a test file and an optional
pattern of titles. `pipeline.mjs branch ready` refuses a branch with no open pull request
or one of prose alone, asks the slot's new optional `deployed.sh` which commit the
environment runs, and creates and deploys, deploys, or does nothing. `pipeline.mjs run
end-to-end --file <path> [--titles <pattern>]` then runs the stage script with
`TROPIS_TEST_FILE` and `TROPIS_TEST_TITLES`. The run joins no concurrency group, saves no
cache and uploads nothing.

**Evidence:** adopter-053214 paid a whole pipeline run for each attempt at one browser
test, and made its stage stop at its first failure to save minutes, which hid every later
failure. Raised in its upstream flush of 2026-12-09.

**Rejected:** Joining the environment's concurrency group, because GitHub keeps one
pending job per group and would cancel a pull request's pending deploy; the stage lock
keeps two end-to-end runs apart instead. Deploying on every run, which spends the minutes
the run exists to save. Reading what the environment runs from the pipeline's runs, which
do not see a deploy made by hand. Creating an environment for a branch without a pull
request, which nothing would remove (FW-029).

**Consequences:** A project adds `deployed.sh` and copies the caller before it can use the
run; without `deployed.sh` the run refuses, naming the file. An end-to-end stage that
ignores the two variables runs its whole suite.

## FW-101: A project records what starts its own workflows, and its checks hold it to the record

**Date:** 2026-12-10 · **Status:** Accepted; built by the backlog item
`a-workflow-starts-only-when-it-may-have-work`, raised by first-adopter's upstream
flush from its queue entry of 2026-11-15.

**Decision:** A project records every automatic trigger of its own workflows (every
event but `workflow_dispatch` and `workflow_call`) in `.github/workflow-triggers.yaml`,
one entry for each workflow and event saying how often it starts, what it bills and
why. The record sits beside the workflows, not inside `.github/workflows/`, where
GitHub reads every YAML file as a workflow. The check is an installed guard,
`.tropis/guards/workflow-triggers.test.js`, calling `.tropis/scripts/workflow-triggers.js`,
so it runs in every project's `npm --prefix .tropis test` and in the framework stage of
its pipeline. It fails on a trigger with no entry, an entry with no trigger, any
`workflow_run`, and a `push` or pull request trigger with no branch, path or tag filter
outside the workflow that calls the pipeline; an entry's `exception` lets the last two
through. The pipeline's caller is checked like any workflow except for that filter, and
`templates/workflow-triggers.yaml` ships the entries for its triggers. `ci-minutes.mjs`
keeps a job once by its name, start, end and runner, no longer by its id.

**Context:** GitHub bills every job that gets a runner, rounded up to a whole minute,
also a job whose only step finds nothing to do. Nothing told a project what may start
its own workflows. first-adopter added a workflow on `workflow_run` the day after a
review of its CI cost; it started a run after every pipeline run and was skipped by its
own job condition on 9 of its first 15. A `workflow_run` trigger cannot filter on how
the finished run ended, so a workflow chained after the pipeline starts after every run.
A check of the workflow files against a record of their triggers is the one thing that
sees a new automatic trigger before it bills. The same day first-adopter learned that a
re-run attempt's job list holds copies of the jobs the attempt did not run again, so
counting every job listed counts those runners twice.

**Alternatives considered:** exempting Tropis's own workflows by name, which is not
needed because the installed `tropis-*.yml` start only on `workflow_call`; removing the
caller's daily `schedule`, which a criterion of the shipped backlog item
`sweep-closed-pull-request-environments` asserts, so the shipped record says what it
bills and to delete it without `pipeline/branch/list.sh`; flagging an exception that
excuses nothing, which was not asked for; and, for the record, a Markdown table, whose
cells are parsed by convention, in place of YAML, which needs no parser of its own.

**Consequences:** Every project's check fails until it records its caller's triggers,
so the release notes carry a step to do by hand: copy the shipped record and add an
entry for each other trigger. A trigger a project adds later is seen before it bills.
The check reads files, so it cannot see a job that starts a runner and exits at once;
the tests rule says to measure that with `ci-minutes.mjs`.

## FW-102: A pull request is labelled before its environment is created, and only a labelled one starts the closing job

**Context:** Every closing pull request started `branch-remove`, which checks out, installs
Node, restores packages and plans, only to find in most cases nothing to remove: a prose
pull request never got an environment, and a project with no `pipeline/branch/` has none
at all. In a second project 46 of 80 closing jobs in its first days ran under 20 seconds;
in the first adopter, 28 of 37. Each is a billed minute. FW-078 made the close start that
one job alone, and a decision taken in another job would cost the same minute, so it must
come from what a job's `if` can read without a runner: the event payload or the
repository's settings.

**Decision:** `branch create --if-open <number>`, once GitHub says the pull request is open
and before it runs `create.sh`, adds the label `tropis-environment` to the pull request,
and exits 1 creating nothing when it cannot. The closed event's payload carries the
labels, so `branch-remove` starts only when
`contains(github.event.pull_request.labels.*.name, 'tropis-environment')`. The label is
added before the environment, so a creation cut short by a cancel still leaves the marker.

**Alternatives considered:** a repository variable saying the project has environments,
which needs an admin and cannot tell a prose pull request from another; a skip-marker on
pull requests with no environment, which would label every pull request of a project
without environments and make the plan job, which never writes, need write; the pull
request's body or title as the marker, which people edit; leaving `branch-remove` as it is
and making it cheaper, which still bills a minute.

**Consequences:** The caller template grants `pull-requests: write`, and a project with
`pipeline/branch/` whose own caller grants read sees its environment's creation fail,
naming the permission, until it changes one word; the release notes say so as a step by
hand. An environment whose label was removed by a person, or made before this release, is
removed by the sweep (`pipeline/branch/list.sh`), not by the close. The label stays on a
pull request after its environment is removed; a reopen re-adds it harmlessly, and a second
close only removes again, which `remove.sh` must already survive. Built by the backlog item
`closing-a-pull-request-without-an-environment-starts-no-job`.

## FW-103: A draft pull request starts no pipeline job, and marking it ready starts the run

**Date:** 2026-12-10 · **Status:** Accepted; built by the backlog item
`pipeline-runs-when-a-pull-request-is-ready`. Amends FW-097, whose draft proved a test
through its own runs.

**Context:** Every push to an open pull request started a full pipeline run. In two
projects the runs before a branch's last one were about half of all pull-request minutes,
1,027 of them in 4 days (Dec 6 to 10, 2026). Some of those earlier runs found real
failures, so an agent still needs a way to ask for one run while it works. GitHub already
has the signal: a draft. Marking it ready is `ready_for_review`, which the caller template
already starts a run on (FW-097); converting it back is `converted_to_draft`, which no
caller lists, so it starts nothing.

**Decision:** In `templates/github/tropis-pipeline.yml`, the `plan` and `gate` jobs start
only when the pull request is not a draft (`github.event.pull_request.draft != true`; on a
push there is no pull request and the test holds). Every other job that runs on an open
pull request needs `plan` and is false without it; `branch-remove` and `branch-sweep` are
untouched, so closing a draft still removes an environment it has. Marking a pull request
ready creates its environment unless a green run of it already had code: `plan --action
ready_for_review --passed <commit>` computes whether the pull request was prose at the
passed commit, and `createDecision` returns `run` for `ready_for_review` unless that is
known to be false. An unknown answer creates again, which `create.sh` must already
survive. An agent opens a pull request as a draft while its work is unready; to have one
run while working, it marks the pull request ready and converts it back to a draft once
the run has started (the run goes on, as its jobs read the payload of the event that
started it); to prove a test on its own environment it does that once, so the run creates
the environment, and then runs the one-test workflow as often as needed. When the work is
ready, FW-097's sequence applies, less its wait for a push's run, since a draft's push
starts none.

**Alternatives considered:** a label or a commit-message marker for work in progress
(people and agents forget it, and a label event would have to be a trigger); filtering in
the caller (a caller cannot filter `on:` by draft, and callers are the project's, so every
project would edit its own by hand); running only the framework checks on a draft (still a
billed job per push, the cost this removes); a `workflow_dispatch` input to ask for one
run (the caller is the project's, and a run started by hand is not a pull request run, so
its gate is not the pull request's check).

**Consequences:** The required check on a draft is skipped, which is safe: a draft cannot
merge, and marking it ready starts a run whose gate is the newest check on the head
commit. `firstGreenRun` counts only a run whose gate concluded `success`, so a draft's
skipped gate never counts as code that already passed. A project that wants every push to
a draft checked opens it ready instead. The one-test workflow on a draft that was never
marked ready creates an environment no label marks, which the close does not remove; the
sweep does, where the project has `pipeline/branch/list.sh`. The change is in the file
`/update` replaces, so projects get it with no step by hand.

## FW-104: The plan job decides the gate when the plan starts no stage job

**Context:** A run whose plan says `framework=run` or `skipped` and every other stage
`skipped` or `empty` started two jobs, `plan` and `gate`, and the gate job did seconds of
work: checkout, Node, one call of `pipeline.mjs gate`. GitHub bills each job rounded up to
a whole minute. In one adopter, 159 such runs cost 447 minutes in 4 days (Dec 6 to 10,
2026), when they were still three jobs. FW-090 rejected folding the gate into the plan job
because the ruleset requires the check `pipeline / gate` and `pipeline.mjs passed` finds a
green run by a job named `gate`.

**Decision:** The plan job has a step `gate`, after `framework` and before `host`. It runs
when the plan starts no stage job (`sanity`, `unit`, `integration`, `end-to-end` not `run`,
`end-to-end-on` not `environment`), planning wrote a branch value and the framework step
did not fail. It calls `pipeline.mjs gate` as the gate job does, every other stage
`skipped`, and writes `gated=yes` only when the gate passed and its decision is not
`deploy=run`. The gate job's `if` gains `&& needs.plan.outputs.gated != 'yes'`, so it is
skipped then and runs as before otherwise. `gateIsGreen` also accepts a job named `plan`,
or ending in `/ plan`, whose step `gate` concluded `success`.

**Evidence:** GitHub's documentation, *Troubleshooting required status checks*, says
"Successful check statuses are `success`, `skipped`, and `neutral`", and a job skipped by a
conditional reports success. The 447 minutes above. Jobs a run starts, for a project that
fills all five stages and no branch slot:

| Run | Before | After |
|---|---|---|
| A push to a pull request of prose and framework files only | 2 (plan, gate) | 1 (plan) |
| A push to the main branch whose files passed on its pull request and deploys nothing | 2 | 1 |
| A push to a pull request changing code | unchanged | unchanged |
| A push to the main branch that deploys | unchanged | unchanged |

**Alternatives considered:** deciding eligibility in `pipeline.mjs plan` as a new plan
line, which would change the plan's printed output, pinned by many tests, for nothing the
workflow cannot already read; letting the deploy job read the plan job's decision, which
would add one inline path that deploys, when a deploying run already has stage work or a
branch slot; running the inline gate after a failed framework step, which would only hold
a second time what the gate job then holds anyway.

**Consequences:** The merge is exactly as strict, because only a gate step that passed can
skip the gate job; a plan job that fails, is cut short or never writes `gated` leaves the
gate job to run under `always()` and hold. A project that owns its pipeline keeps its
copy. A run with one job shows its gate in the plan job's summary. This holds on GitHub
only once a release carrying it is installed, and this repository's own runs show it then.
Built by the backlog item `paperwork-pull-request-runs-one-job`, amending FW-090's
rejection of folding the gate into the plan job.

## FW-105: Paperwork waits in one queue on origin and lands about once a day, or at once when work waits on it

**Date:** 2026-12-10 · **Status:** Accepted; built by the backlog item
`paperwork-lands-once-a-day-unless-work-waits`. Amends FW-076.

**Decision:** On a gated main branch every session's paperwork waits in one queue: the
branch `tropis/paperwork` on `origin`, its steps the commits on top of a main-branch
commit, one per step. A session makes each step in a worktree of its own and adds it with
`paperwork.mjs add`, which refuses a step that is not prose by the pipeline's plan,
cherry-picks the session's new steps onto the queue and pushes with a lease, retrying
when another session got there first; a sprint's team member adds to it as any session
does. A step is known by its author email, author date and subject, which a cherry-pick
and a rebase merge keep, so a step already queued or already landed is not added twice.
Commands decide when the queue lands, not an agent's sense of urgency: at once before
anything that needs a queued step on the main branch (a dispatch, a claim, adding an
item to a running sprint, a release, a step another session must read there), when
`add`, `status` or `/next` says it is due because its oldest step is a day old, and when
the developer says so; nothing asks the developer's word. Landing is a merge under the
merge token: `paperwork.mjs land` rebases the queue on `origin/main`, pushes it, opens its
pull request or finds the open one, and sets it to merge itself by rebase through
`auto-merge.mjs`, which refuses a pull request that is not prose; the session waits with
`main-status.mjs --pull-request` and runs `land` again when the branch falls behind. A
claim enters the queue only under the merge token and lands at once, so the overlap
check still sees every earlier claim on the main branch.

**Evidence:** in first-adopter, one session batch per sitting and one pull request per
step for each sprint team member came to about 60 paperwork pull requests in 4 days, and
their pipeline runs were a quarter of its billed minutes (Dec 6 to 10, 2026). Each pull
request costs a run when it opens, one when it merges and one on the push to the main
branch.

**Rejected:** An agent judging urgency: a rule tied to the commands that read the main
branch is checkable, a judgement is not. A scheduled workflow opening the pull request:
a pull request opened with the workflow's own token starts no workflow run on GitHub, so
its checks would never start. Keeping one batch per session and dropping only the
developer's word: each session would still open its own pull request, and a sprint runs
several sessions at once. Rebasing the session's own branch onto the queue: a branch
started from a newer main-branch commit than the queue's would replay main-branch
commits onto the queue.

**Consequences:** Paperwork sits on `origin` for up to a day before the main branch has
it; a session that needs it there sooner lands it. A push to the queue while its pull
request is open starts another run of that pull request. A project on an older release
keeps its sessions' batches until it updates; the queue and a session's own batch never
meet, since both land prose by rebase.

## FW-106: A repository variable chooses where the shipped workflows' jobs run

**Context:** Every job in the four workflows Tropis ships named `ubuntu-latest`, and
those files are replaced on update. A private project whose GitHub-hosted minutes
cost money could move its jobs to a runner of its own only by owning the whole
pipeline, and with it every later fix to it.

**Decision:** Every job's `runs-on` reads the repository variable `TROPIS_RUNS_ON`: a
label, or a JSON list or object parsed with `fromJSON` when it starts with `[` or `{`.
Unset or empty, it is `ubuntu-latest`. It is ignored when the event says the
repository is public, and the plan job then warns. One value serves every job.

**Alternatives considered:** a `workflow_call` input set in the project's own
`pipeline.yml`, which is reviewable but locks a gated project out when its runner is
off, since the pull request that moves the jobs back waits for that runner, and which
would need threading through the staging and one-test callers too; a field in
`.tropis/project.json`, which `runs-on` cannot read before a checkout; one variable
per job, which nothing asks for yet.

**Consequences:** The choice lives in the repository's settings, not in a reviewed
file, so it shows in no diff; the guide says where to look. A self-hosted runner must
carry bash, git, curl, tar and `gh`. A fork's pull request in a public repository never
reaches a project's own machine through these workflows. Built by the backlog item
`project-chooses-where-its-jobs-run`.
