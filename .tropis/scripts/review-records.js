// Shared machinery: no part of this file is project-owned.
/**
 * What each plan's review record lacks, for guards/review-record.test.js.
 *
 * `pullRequest: true` drops the exemption for a plan executed on this branch. The
 * framework checks run on a pull request event only in CI, where the record is owed
 * before the pull request can merge; an executor's local suite runs without it, between
 * its handover and the reviewer's record. Without the flag a missing record could fail
 * only once the plan was on the main branch, and since FW-090 the push to the main
 * branch skips the framework checks on a tree that already passed, so the failure
 * landed on a later, unrelated pull request.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { markedTests, testPatternsFrom } from './plan-binding.js';

/**
 * Placeholders that mean "nobody filled this in".
 *
 * `[^>\n]` not `[^>]`: without the newline exclusion the pattern spans a line
 * break and matches prose that merely DISCUSSES a placeholder. A review record
 * quoting one while explaining it is legitimate content, and an earlier draft of
 * this guard flagged exactly that.
 */
export const PLACEHOLDER = /<paste [^>\n]*>|<list>|<n>|yes \/ no|<result, or [^>\n]*>|<one line per gap>/;

/** Blank out inline `code` spans — a record may quote a placeholder to discuss it. */
export function stripInlineCode(text) {
  return text.replace(/`[^`\n]*`/g, '``');
}

/** Only the sections a human is supposed to fill after the fact. */
const RECORD_SECTIONS = /^## (Verification record|Review record|Handover report)/m;

/** Blank out fenced code blocks, preserving line count. */
export function stripFences(text) {
  let inFence = false;
  return text
    .split('\n')
    .map((line) => {
      if (/^\s*```/.test(line)) {
        inFence = !inFence;
        return '';
      }
      return inFence ? '' : line;
    })
    .join('\n');
}

/**
 * The part of a plan from its first record HEADING onward.
 *
 * Two scoping bugs were found here before this plan was dispatched, both
 * producing false positives that would have sent an executor to "fix" text that
 * was correct:
 *
 *   1. indexOf(m[0]) matched the heading text inside backticks in prose and
 *      sliced too early. Use search(), which honours the ^ anchor.
 *   2. A handover report legitimately QUOTES another plan's record as evidence,
 *      inside a code fence. The quoted heading matched. Fences are stripped first.
 */
export function recordPortion(text) {
  const stripped = stripInlineCode(stripFences(text));
  const idx = stripped.search(RECORD_SECTIONS);
  return idx === -1 ? null : stripped.slice(idx);
}

/**
 * Was this plan already executed on `origin/main`?
 *
 * Under parent review the executor writes the handover and the REVIEWER writes
 * the record, so between those two commits the record legitimately does not
 * exist. Without an exemption the suite is red on every parent-review branch
 * from the handover commit until merge — making "full suite green" a criterion
 * the executor cannot satisfy, and turning the pull request's CI red for reasons
 * unrelated to the work. Found reviewing P13.
 *
 * The exemption is deliberately NOT "any plan file this branch touched". That
 * version was written first and is too wide: it lets a branch DELETE a review
 * record from an already-merged plan and stay green. The question asked here is
 * narrower — did the handover report exist on origin/main? If it did, the record
 * was owed then and is still owed. If it did not, this branch is the execution
 * and the reviewer has not had their turn yet.
 *
 * Fails CLOSED. If origin/main cannot be read — a shallow clone, a detached
 * checkout with no remote — nothing is exempt and every plan is checked. A guard
 * that switches itself off when it cannot orient is worse than one that is noisy.
 */
function executedOnMain(root, name) {
  const result = spawnSync(
    'git',
    ['show', `origin/main:docs/superpowers/plans/${name}`],
    { cwd: root, encoding: 'utf8' }
  );
  if (result.status !== 0) return true; // not on main, or unreadable — fail closed
  // Fences stripped for the same reason the caller strips them: a plan may QUOTE a
  // handover heading inside a code block. One that specifies fixture files which are
  // themselves sample plans quotes it twice, and the raw text then says the plan was
  // already executed when main carries no handover at all — so the branch that is the
  // execution loses its exemption and goes red for the reviewer's unwritten record.
  return /^## Handover report/m.test(stripFences(result.stdout));
}

/** A project with no plans directory yet has no plans. */
function planFiles(root) {
  const plansDir = resolve(root, 'docs/superpowers/plans');
  if (!existsSync(plansDir)) return [];
  return readdirSync(plansDir)
    .filter((f) => f.endsWith('.md'))
    .map((f) => join(plansDir, f));
}

/** True when the checks run on a pull request event (GitHub Actions sets this). */
export function onPullRequest(env = process.env) {
  return env.GITHUB_EVENT_NAME === 'pull_request';
}

/**
 * `{ missing, placeholders, unrouted, tests }`, each a list of `<plan file>: <what it lacks>`:
 *   missing      `<plan>: a handover report and no review record`
 *   placeholders `<plan>: an unfilled placeholder <hit>`
 *   unrouted     `<plan>: a review record with no Learnings routed section`
 *   tests        `<plan>: a review record with no Tests changed section`, or
 *                `<plan>: Tests changed does not name <path>` for each test the plan's
 *                File Structure marks and the section leaves out. Presence only: what
 *                the section says of an adapts file is the reviewer's.
 */
export function reviewRecordFindings(root, { pullRequest = false } = {}) {
  const missing = [];
  const placeholders = [];
  const unrouted = [];
  const tests = [];
  let extra = [];
  try {
    extra = testPatternsFrom(JSON.parse(readFileSync(join(root, '.tropis/project.json'), 'utf8')));
  } catch { /* no settings: the default patterns alone */ }
  for (const file of planFiles(root)) {
    const name = basename(file);
    const text = readFileSync(file, 'utf8');

    // A plan that was executed carries a handover report. It must also carry a
    // review record — an executed plan that nobody recorded reviewing is the
    // failure this check exists for.
    const body = stripFences(text);
    if (/^## Handover report/m.test(body) && !/^## Review record/m.test(body)) {
      // Executed on this branch and not yet reviewed — the reviewer's turn, except on
      // a pull request, which is the last run before the plan reaches the main branch.
      if (pullRequest || executedOnMain(root, name)) {
        missing.push(`${name}: a handover report and no review record`);
      }
    }

    const portion = recordPortion(text);
    const hit = portion?.match(PLACEHOLDER);
    if (hit) placeholders.push(`${name}: an unfilled placeholder ${hit[0]}`);

    // planning.md requires five sections; until this check the guard checked that a
    // record existed and had no placeholders, and nothing more. Scoped to the
    // review-record portion with the same fence and inline stripping recordPortion
    // applies — a plan that quotes the heading in prose is not a plan that has one.
    const stripped = stripInlineCode(body);
    const idx = stripped.search(/^## Review record/m);
    if (idx !== -1 && !/^### Learnings routed/m.test(stripped.slice(idx))) {
      unrouted.push(`${name}: a review record with no Learnings routed section`);
    }

    // The section keeps its inline code: the paths it lists are in backticks.
    const marked = markedTests(body, extra);
    const record = body.search(/^## Review record/m);
    if (record !== -1 && marked.length > 0) {
      const from = /^### Tests changed\s*$/m.exec(body.slice(record));
      if (!from) {
        tests.push(`${name}: a review record with no Tests changed section`);
      } else {
        const rest = body.slice(record + from.index + from[0].length);
        const next = /^##+ /m.exec(rest);
        const section = next ? rest.slice(0, next.index) : rest;
        for (const { path } of marked) {
          if (!section.includes(`\`${path}\``)) tests.push(`${name}: Tests changed does not name ${path}`);
        }
      }
    }
  }
  return { missing, placeholders, unrouted, tests };
}
