---
paths: ["**/__tests__/**","**/*.test.*","**/*.spec.*","test/**","tests/**","pipeline/**",".github/workflows/**","Tests/**"]
---
# Test-design lessons that transfer
<!-- layer: framework -->

These are not a standard test-rule set. They are the lessons that survived
extraction: they name no language, platform, or domain, and they fire when
someone is writing a test, or the pipeline stage or workflow that runs one.

- **Mocking the data a unit receives stops you testing whoever produces it.** Where
  two units agree on a shape and nothing forces them to — a value written by one
  and read back by the other, across a queue, a record, or storage — mock-and-assert
  on each side passes while the pair is broken. Add one test that runs the real
  sequence.

  Both sides can have tests and both can pass: a consumer's test that supplies the
  field itself, rather than letting the real producer write it, passes against a
  path that never worked. (Incident:
  `.tropis/rules/incidents/tests.md#a-consumer-test-that-wrote-its-own-field`)

- **A path-existence guard must answer about the tree under test.** A helper that
  checks one checkout and falls back to another will report a hit from a directory
  the branch never touched: an isolated worktree rename stays green until merge,
  when the primary checkout finally holds the new layout. A hit counts only when
  its realpath lies inside the checkout that was searched. A link that escapes
  into another tree is not a hit.

  **Precondition:** the project executes plans in isolated worktrees and has a
  helper that looks in more than one checkout — a plan worktree and the primary
  checkout, say. Where nothing looks beyond the tree under test, the fallback cannot
  arise.

- **Assert a shared fake by name, not by call index or total count.** Where several kinds
  of call go through one fake, "called twice" and "the third call was X" break the day a
  new kind of call is added — and they break in tests that have nothing to do with it.
  Filter the recorded calls by name and assert on that list. Counting every call would
  also pass if the code produced two of the one you care about.

- **A fixture reused for a new purpose must be checked for that purpose.** A captured
  input was chosen for one property and carries others nobody looked at. Reused to test
  something else, it can fail in a way the code under test hides — a step that never
  throws, a fallback that renders empty — and the test passes on a fixture that never
  exercised what the test is named after. Before relying on it, assert the property the
  new test depends on.

- **A test filter that matches part of the checkout's path selects everything.** Where
  plans run in worktrees named after the plan, a path pattern taken from the plan's
  subject can match the worktree directory itself, and then every test in it runs. A
  filter that selects everything looks exactly like one that worked. Anchor the pattern
  to the test file, or use a fragment that cannot occur in the checkout's name.

- **Do not assert platform-formatted values exactly.** Dates, `Intl`, currency and
  number formats resolve against the host's locale, so a literal like `'14 Jul'` passes
  for its author and fails on a machine that formats month-first. Assert the wording you
  control and build the expected value with the same formatter. Where a fixed format is
  the product decision, pin the locale in the code, not the test — and never pin it in
  the code only to make a test pass: in one project that changed the date format for
  every user.
- **A precise check that replaces a crude one must still catch what the crude one caught.**
  Before deleting a broad check — a substring match, a catch-all — run the cases it caught
  against its replacement, and add any the replacement misses to its tests. A replacement
  written to its own table of cases passes that table and can still fall silent on shapes
  the old check caught by accident, and nothing reports the silence until someone probes
  beyond the table. (Incident:
  `.tropis/rules/incidents/tests.md#a-tokenizer-that-went-quiet-on-real-commits`)
- **A deadline in a test stops a hang; it is not something the code must beat.** Where a
  test runs something that polls a fake until the fake's last answer ends it, give that
  run a deadline it cannot reach on any machine, and pass a short one only in a test of
  the deadline itself. A deadline the fake's sequence must beat makes the answer depend
  on how busy the machine is: the test fails on a loaded machine and passes on the rerun
  with nothing changed. Slow every call of the fake in one test, so a deadline tightened
  later is caught. (Incident:
  `.tropis/rules/incidents/tests.md#two-polling-cases-that-lost-to-a-busy-machine`)
- **A test of something that keeps state in a shared folder gives it a folder of its
  own.** A script or hook that writes a marker into the machine's temporary folder, keyed
  by a name the test chose, leaves it there after the run. A name built from the process
  id comes round again — process ids are reused, sooner the busier the machine — and a
  later run then starts from the earlier run's state: the case fails, and passes on the
  rerun with nothing changed, which reads as load. Point the shared folder (`TMPDIR`, a
  home or cache directory) at one the test creates and removes, and draw names at
  random. (Incident:
  `.tropis/rules/incidents/tests.md#six-hook-cases-that-inherited-an-earlier-runs-markers`)
- **A suite that writes to shared services keeps its record of what it wrote off the
  runner.** A cancelled GitHub Actions job's scripts never hear the cancel: the runner
  signals only the step's entry process and kills the rest ten seconds later, so a stage
  script under a wrapper runs no trap and no teardown. Where a pipeline cancels
  superseded runs, the record of what a suite wrote must live somewhere the next run can
  read, and be swept by the next run of the same environment and when the pull request
  closes.

## Which level a test belongs at

The pipeline gives each kind of automated check a stage, and five principles say what
goes in which.

- **Test each boundary once, in the cheapest place that can see it.**
- **Check your own changes on pull requests, and only where a change can break
  something.**
- **Check outside services for changes on a schedule that alerts and never blocks a
  merge.**
- **Make no paid calls.**
- **Deterministic or not at all.**

Five levels follow, each with its place. Code: the unit stage, each test beside the
module it tests. Output compared with approved results: the integration stage. Journeys
through the deployed product: the end-to-end stage. A watch for changes in outside
services: a scheduled workflow of the project's own, outside the pipeline. What only a
person can judge: by hand, recorded in the verification log.

A test that reaches a real outside service sits in one top-level folder named for its
kind. A folder with a general name that holds only one kind suggests the others belong
there too. (Incident:
`.tropis/rules/incidents/tests.md#a-fix-history-with-no-break-from-a-vendor`)

## Which criterion a test covers

**A test that runs what an acceptance criterion describes names it in a tag.** The
backlog board counts a criterion as covered at a test level only when a test carries a
comment, in the test's own language, of the form
`covers <level>: <backlog id>#<criterion number>`. The level is the stage that runs the
test: `sanity`, `unit`, `integration` or `end-to-end`. The number counts from 1 in the
backlog item's `acceptanceCriteria`, and several references share one tag, separated by
commas: `covers unit: <backlog id>#1, <backlog id>#3`.

Add the tag when you write or change a test that runs what a criterion of a `building`
or `shipped` backlog item describes — a plan's table mapping criteria to tests names
them — on the line above the test case, not at the top of the file. Tag only a test that
runs the sequence the criterion describes: an untagged criterion shows on the board as a
gap, which is true, and a tag on a test of one side of it hides that gap. A criterion
checked by hand is counted from its entry in the verification log, never from a tag.

## A test changed with the code it checks

**A test edited in the same change as the code it checks proves nothing about that
change.** It passes because it was edited to, so a regression can pass review by
quietly loosening the test that would have caught it. Before you edit an existing test,
in a plan or not, say which of two things you are doing: the test **adapts** to the
code — a rename, a moved import, a new case — and nothing it expected moves; or the test
**changes** — an expectation it held stops holding, because a criterion or a decision
says the behaviour should now differ. Say it where the change is reviewed: in a plan,
the File Structure row's mark; otherwise, the commit body. When you cannot name what
allows a changed expectation, the code is what is wrong, not the test.

## What may start a workflow

GitHub bills every job that gets a runner, rounded up to a whole minute, also a job whose
only step finds nothing to do. So in a project's own workflows:

- **No workflow starts after every run of another.** A `workflow_run` trigger cannot
  filter on how the finished run ended, so a workflow chained after the pipeline starts
  after each of its runs. Put the work in the workflow it follows, as a job that needs
  the one it waits on. (Incident:
  `.tropis/rules/incidents/tests.md#a-workflow-that-started-after-every-pipeline-run`)
- **A plan that adds an automatic trigger, or widens one, says how often it starts and
  what it bills for each merged pull request**, and the project records it in
  `.github/workflow-triggers.yaml`: every event but `workflow_dispatch` and
  `workflow_call`, with how often it starts, what it bills and why.
  `.tropis/guards/workflow-triggers.test.js` fails, naming the workflow and the event,
  on a trigger with no entry, an entry with no trigger, any `workflow_run`, and a `push`
  or pull request trigger with no branch, path or tag filter outside the workflow that
  calls the pipeline. An entry lets one of the last two through only with an
  `exception` saying why.
- **The check reads files, so it cannot see a job that starts a runner and exits at
  once.** Only measuring finds that. Measure billed minutes for each merged pull request
  from the jobs of each run, as `node .tropis/scripts/ci-minutes.mjs <from> <to>` does:
  each job rounded up to a whole minute, counting each runner once by the job's name,
  start, end and runner, because a re-run attempt lists copies of the jobs it did not
  run again.
<!-- generated by .tropis/scripts/generate-rules.mjs · sha256:5189143e5bc35824e9a95d6fd5cb1698694c2075ec2d2cbc0804cb1bdc195e29 -->
