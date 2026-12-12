#!/usr/bin/env node
// Shared machinery: no part of this file is project-owned.
/**
 * The paperwork queue: one branch on `origin` that holds every session's prose steps not
 * yet on the main branch, and lands them through one pull request merged by rebase
 * (framework/workflow.md, *Paperwork waits in one queue and lands about once a day*;
 * decision FW-105).
 *
 * The queue is the branch tropis/paperwork. Its steps are the commits of its tip that
 * `origin/main` does not hold, oldest first, less any whose identity a main-branch commit
 * already carries. A step's identity is its author email, author date and subject: a
 * cherry-pick and GitHub's rebase merge keep all three while changing the hash.
 *
 *   paperwork.mjs [status]   one line: how many steps wait, how old the oldest is, and
 *                            `Due:` once it is DUE_HOURS old; exit 0, 2 when origin
 *                            cannot be read
 *   paperwork.mjs add        puts the current branch's new steps on the queue: every
 *                            commit of HEAD that neither the main branch nor the queue
 *                            holds, each refused unless the pipeline's plan says it is
 *                            prose, cherry-picked in order onto the queue's tip (or onto
 *                            origin/main when there is no queue) and pushed with a lease;
 *                            a lost lease starts again, at most MAX_ROUNDS times. Exit 0
 *                            added or nothing to add, 1 a step is not prose, 2 it could
 *                            not, 3 a step conflicts with the queue. Needs a clean tree.
 *   paperwork.mjs land       rebases the queue on origin/main and pushes it, opens its
 *                            pull request or finds the open one (REST only, never
 *                            `gh pr`), and sets it to merge itself by rebase through
 *                            autoMerge from ./auto-merge.mjs. Exit 0 set or nothing to
 *                            land, 1 not set, 2 it could not, 3 the queue conflicts with
 *                            the main branch. It does not take the merge token: the
 *                            session takes it first.
 *
 * Every command also takes --ref <ref> (tests only): a branch under refs/heads/, never
 * the main branch. Every command reads origin with `git ls-remote` and fetches the main
 * branch and the queue into their remote-tracking refs; a queue absent on origin has its
 * tracking ref deleted. Work happens in a temporary detached worktree under the system's
 * temporary directory, removed afterwards whatever happened; each command first prunes
 * worktrees whose directory is gone. Every stdout line starts `Paperwork:`. gh runs only
 * when origin is on GitHub. next.mjs imports paperworkStatus.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { autoMerge } from './auto-merge.mjs';
import { originOnGitHub } from './main-status.mjs';
import { planStages } from './pipeline.mjs';

export const QUEUE_REF = 'refs/heads/tropis/paperwork';
export const DUE_HOURS = 24;
export const MAX_ROUNDS = 5;
const MAIN_REF = 'refs/heads/main';
const MAIN_TRACKING = 'refs/remotes/origin/main';
const LINE = 'Paperwork:';
const REF_PATTERN = /^refs\/heads\/[A-Za-z0-9._/-]+$/;
const USAGE = 'usage: paperwork.mjs [status | add | land] [--ref <ref>]\n';

const firstLine = (text) => String(text ?? '').split('\n').map((l) => l.trim()).find(Boolean);
const noStop = (text) => String(text).replace(/\.$/, '');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Why a ref may not be the queue, or undefined. */
export function refRefusal(ref) {
  if (!REF_PATTERN.test(ref)) return '--ref must be a branch under refs/heads/';
  if (ref === MAIN_REF || ref === 'refs/heads/master') return '--ref must not be the main branch';
  return undefined;
}

/** { command, ref? } from the command line, or null when it is not understood. */
export function parseArgs(argv) {
  const rest = [...argv];
  const opts = { command: 'status' };
  if (rest[0] && !rest[0].startsWith('-')) opts.command = rest.shift();
  if (!['status', 'add', 'land'].includes(opts.command)) return null;
  while (rest.length > 0) {
    const flag = rest.shift();
    const value = rest.shift();
    if (flag !== '--ref' || value === undefined || refRefusal(value)) return null;
    opts.ref = value;
  }
  return opts;
}

/** The identity a step keeps through a cherry-pick and a rebase merge. */
export function stepIdentity({ email, date, subject }) {
  return `${email}\n${date}\n${subject}`;
}

/** Whether a step written at `date` (ISO 8601) is due to land at `nowMs`. */
export function isDue(date, nowMs) {
  return nowMs - Date.parse(date) >= DUE_HOURS * 3600000;
}

/** How long ago `date` was, in whole hours from an hour, otherwise in whole minutes. */
export function ageText(date, nowMs) {
  const minutes = Math.max(0, Math.floor((nowMs - Date.parse(date)) / 60000));
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h` : `${minutes} min`;
}

/**
 * The status line for `steps` (oldest first, each with an ISO `date`), and the number
 * of an open pull request from the queue, if any.
 */
export function statusLine(steps, nowMs, openPull) {
  if (steps.length === 0) return `${LINE} nothing queued.`;
  const oldest = steps[0].date;
  let line = `${LINE} ${plural(steps.length, 'step')} queued, the oldest written ${ageText(oldest, nowMs)} ago.`;
  if (isDue(oldest, nowMs)) line += ' Due: land it (paperwork.mjs land).';
  if (openPull) line += ` Pull request #${openPull} is open.`;
  return line;
}

function git(ctx, args, cwd = ctx.root) {
  return spawnSync('git', args, { cwd, env: ctx.env, encoding: 'utf8' });
}

const failure = (r, what) => noStop(firstLine(r.stderr) ?? `${what} failed`);

function open(root, env, ref = QUEUE_REF) {
  const refused = refRefusal(ref);
  if (refused) return { error: refused };
  const origin = originOnGitHub(root, env);
  if (origin.error === 'no remote named origin') return { error: origin.error };
  const branch = ref.slice('refs/heads/'.length);
  return {
    root, env, ref, branch, tracking: `refs/remotes/origin/${branch}`, github: origin.error === undefined,
  };
}

/**
 * Reads origin: { main, queue } with each a sha or null, after fetching the main branch
 * when `needMain` or when the queue exists, and the queue when it exists. { error } when
 * origin cannot be read.
 */
function readOrigin(ctx, { needMain = true } = {}) {
  const listed = git(ctx, ['ls-remote', 'origin', ctx.ref, MAIN_REF]);
  if (listed.status !== 0) return { error: `origin could not be read: ${failure(listed, 'git ls-remote')}` };
  const heads = Object.fromEntries(listed.stdout.split('\n').filter(Boolean)
    .map((l) => l.split(/\s+/)).map(([sha, name]) => [name, sha]));
  const queue = heads[ctx.ref] ?? null;
  if (!queue) git(ctx, ['update-ref', '-d', ctx.tracking]);
  if (!queue && !needMain) return { main: null, queue: null };
  if (!heads[MAIN_REF]) return { error: 'origin has no main branch' };
  const specs = [`+${MAIN_REF}:${MAIN_TRACKING}`, ...(queue ? [`+${ctx.ref}:${ctx.tracking}`] : [])];
  const fetched = git(ctx, ['fetch', '--quiet', '--no-write-fetch-head', 'origin', ...specs]);
  if (fetched.status !== 0) return { error: `origin could not be fetched: ${failure(fetched, 'git fetch')}` };
  const sha = (name) => git(ctx, ['rev-parse', '--verify', '--quiet', `${name}^{commit}`]).stdout.trim() || null;
  return { main: sha(MAIN_TRACKING), queue: queue ? sha(ctx.tracking) : null };
}

/** The commits of `range` (git log arguments), oldest first, with what makes a step. */
function commits(ctx, range) {
  const r = git(ctx, ['log', '--reverse', '--format=%H%x00%P%x00%ae%x00%aI%x00%s', ...range, '--']);
  if (r.status !== 0) return { error: failure(r, 'git log') };
  return {
    list: r.stdout.split('\n').filter(Boolean).map((l) => {
      const [sha, parents, email, date, subject] = l.split('\0');
      return { sha, parents: parents.split(' ').filter(Boolean), email, date, subject };
    }),
  };
}

const identities = (list) => new Set(list.map(stepIdentity));

/**
 * The queue's steps, oldest first: the commits of `queue` not in `main`, less those whose
 * identity the main branch already carries since the two parted. { error } on failure.
 */
function queuedSteps(ctx, { main, queue }) {
  if (!queue) return { list: [] };
  const ahead = commits(ctx, [`${main}..${queue}`]);
  if (ahead.error) return ahead;
  const base = git(ctx, ['merge-base', main, queue]).stdout.trim();
  const landed = base ? commits(ctx, [`${base}..${main}`]) : { list: [] };
  if (landed.error) return landed;
  const known = identities(landed.list);
  return { list: ahead.list.filter((c) => !known.has(stepIdentity(c))) };
}

/** The number of the open pull request from the queue, null when there is none or gh cannot say. */
function openPullRequest(ctx) {
  if (!ctx.github) return null;
  const pulls = findPullRequests(ctx);
  return pulls.error ? null : (pulls.list[0]?.number ?? null);
}

function gh(ctx, args) {
  const r = spawnSync('gh', args, { cwd: ctx.root, env: ctx.env, encoding: 'utf8', timeout: 30000 });
  if (r.error?.code === 'ENOENT') return { error: 'gh is not installed' };
  if (r.error) return { error: `gh could not run: ${r.error.message}` };
  if (r.status !== 0) return { error: `gh failed: ${noStop(firstLine(r.stderr) ?? `exit ${r.status}`)}` };
  return { stdout: r.stdout };
}

function ghJson(ctx, args) {
  const r = gh(ctx, args);
  if (r.error) return r;
  try {
    return { value: JSON.parse(r.stdout) };
  } catch {
    return { error: 'gh answered with something other than JSON' };
  }
}

/** The open pull requests from the queue into main, as { list } or { error }. */
function findPullRequests(ctx) {
  const owner = gh(ctx, ['api', 'repos/{owner}/{repo}', '--jq', '.owner.login']);
  if (owner.error) return owner;
  const login = owner.stdout.trim();
  if (login === '') return { error: 'GitHub named no owner' };
  const found = ghJson(ctx, ['api',
    `repos/{owner}/{repo}/pulls?state=open&head=${encodeURIComponent(`${login}:${ctx.branch}`)}&base=main`]);
  if (found.error) return found;
  if (!Array.isArray(found.value)) return { error: 'gh answered with something other than a list of pull requests' };
  return { list: found.value.filter((p) => Number.isInteger(p?.number)) };
}

/**
 * What paperwork waits to land, as one line. Never throws.
 * @param {string} root the repository root
 * @returns {{ state: 'empty' | 'queued' | 'due' | 'unknown', line: string, steps?: object[] }}
 */
export function paperworkStatus(root, { env = process.env, now = Date.now, ref } = {}) {
  const unknown = (reason) => ({ state: 'unknown', line: `${LINE} could not read the queue — ${noStop(reason)}.` });
  try {
    const ctx = open(root, env, ref);
    if (ctx.error) return unknown(ctx.error);
    const read = readOrigin(ctx, { needMain: false });
    if (read.error) return unknown(read.error);
    return statusOf(ctx, read, now);
  } catch (error) {
    return unknown(error.message);
  }
}

function statusOf(ctx, read, now) {
  const steps = queuedSteps(ctx, read);
  if (steps.error) return { state: 'unknown', line: `${LINE} could not read the queue — ${steps.error}.` };
  if (steps.list.length === 0) return { state: 'empty', line: statusLine([], now()), steps: [] };
  const line = statusLine(steps.list, now(), openPullRequest(ctx));
  return { state: isDue(steps.list[0].date, now()) ? 'due' : 'queued', line, steps: steps.list };
}

/** Whether the plan of `sha` alone is prose; { prose: true } or { prose: false, stages }. */
function proseStep(ctx, sha) {
  const plan = planStages(ctx.root, { base: `${sha}^`, head: sha });
  if (plan.error) return { prose: false, stages: `nothing it can read (${plan.error})` };
  const others = Object.entries(plan.stages).filter(([stage]) => stage !== 'framework');
  if (plan.reason === null && others.every(([, value]) => value === 'skipped')) return { prose: true };
  const running = others.filter(([, value]) => value !== 'skipped').map(([stage]) => stage);
  return { prose: false, stages: running.join(', ') };
}

/** Runs `work(dir)` in a temporary detached worktree at `commit`, removing it afterwards. */
function inWorktree(ctx, commit, work) {
  const holder = mkdtempSync(join(tmpdir(), 'paperwork-'));
  const dir = join(holder, 'worktree');
  try {
    const added = git(ctx, ['worktree', 'add', '--quiet', '--detach', dir, commit]);
    if (added.status !== 0) return { error: failure(added, 'git worktree add') };
    return work(dir);
  } finally {
    git(ctx, ['worktree', 'remove', '--force', dir]);
    rmSync(holder, { recursive: true, force: true });
    git(ctx, ['worktree', 'prune']);
  }
}

const conflicted = (ctx, dir) => git(ctx, ['diff', '--name-only', '--diff-filter=U'], dir)
  .stdout.split('\n').filter(Boolean);

/**
 * Cherry-picks `steps` in order onto `target` in a temporary worktree.
 * { sha, added } | { conflict: step, files } | { error }.
 */
function pickOnto(ctx, target, steps) {
  return inWorktree(ctx, target, (dir) => {
    let added = 0;
    for (const step of steps) {
      const picked = git(ctx, ['cherry-pick', step.sha], dir);
      if (picked.status === 0) {
        added += 1;
        continue;
      }
      const files = conflicted(ctx, dir);
      const pending = git(ctx, ['rev-parse', '--verify', '--quiet', 'CHERRY_PICK_HEAD'], dir).status === 0;
      if (files.length === 0 && pending) {
        // A step the queue already holds comes out empty: git stops instead of failing.
        const skipped = git(ctx, ['cherry-pick', '--skip'], dir);
        if (skipped.status !== 0) return { error: failure(skipped, 'git cherry-pick --skip') };
        continue;
      }
      if (pending) git(ctx, ['cherry-pick', '--abort'], dir);
      if (files.length > 0) return { conflict: step, files };
      return { error: failure(picked, 'git cherry-pick') };
    }
    return { sha: git(ctx, ['rev-parse', 'HEAD'], dir).stdout.trim(), added };
  });
}

/** Pushes `sha` to the queue with a lease on `expected` (empty: no queue). 'pushed' | 'lost' | { error }. */
function pushQueue(ctx, sha, expected) {
  const pushed = git(ctx, ['push', '--porcelain', `--force-with-lease=${ctx.ref}:${expected ?? ''}`,
    'origin', `${sha}:${ctx.ref}`]);
  if (pushed.status === 0) return 'pushed';
  if (/stale info|already exists|fetch first|non-fast-forward/i.test(`${pushed.stdout}${pushed.stderr}`)) return 'lost';
  return { error: `the push was refused: ${failure(pushed, 'git push')}` };
}

const short = (sha) => sha.slice(0, 7);

/** Puts the current branch's new steps on the queue. Returns { exit, lines }. */
export function add(root, { env = process.env, ref, now = Date.now } = {}) {
  const ctx = open(root, env, ref);
  const failed = (reason) => ({ exit: 2, lines: [`${LINE} could not add — ${noStop(reason)}.`] });
  if (ctx.error) return failed(ctx.error);
  git(ctx, ['worktree', 'prune']);
  const dirty = git(ctx, ['status', '--porcelain']);
  if (dirty.status !== 0) return failed(failure(dirty, 'git status'));
  if (dirty.stdout.trim() !== '') return failed('the working tree has uncommitted changes; commit the step first');

  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const read = readOrigin(ctx);
    if (read.error) return failed(read.error);
    const target = read.queue ?? read.main;
    const mine = commits(ctx, ['HEAD', `^${read.main}`, `^${target}`]);
    if (mine.error) return failed(mine.error);
    const base = git(ctx, ['merge-base', 'HEAD', read.main]).stdout.trim();
    const landed = base ? commits(ctx, [`${base}..${read.main}`]) : { list: [] };
    if (landed.error) return failed(landed.error);
    const queued = commits(ctx, [`${read.main}..${target}`]);
    if (queued.error) return failed(queued.error);
    const known = identities([...landed.list, ...queued.list]);
    const steps = mine.list.filter((c) => !known.has(stepIdentity(c)));
    if (steps.length === 0) {
      return { exit: 0, lines: [`${LINE} nothing to add.`, statusOf(ctx, read, now).line] };
    }
    for (const step of steps) {
      if (step.parents.length !== 1) {
        return { exit: 1, lines: [`${LINE} ${short(step.sha)} "${step.subject}" is a merge commit, not a step. Nothing was added.`] };
      }
      const judged = proseStep(ctx, step.sha);
      if (!judged.prose) {
        return {
          exit: 1,
          lines: [`${LINE} ${short(step.sha)} "${step.subject}" is not prose: the pipeline's plan runs ${judged.stages} on it. Nothing was added.`],
        };
      }
    }
    const picked = pickOnto(ctx, target, steps);
    if (picked.error) return failed(picked.error);
    if (picked.conflict) {
      const { sha, subject } = picked.conflict;
      return {
        exit: 3,
        lines: [`${LINE} ${short(sha)} "${subject}" conflicts with the queue in ${picked.files.join(', ')}. Nothing was added; `
          + `make the step again in a worktree started from origin/${ctx.branch} and add it from there.`],
      };
    }
    if (picked.added === 0) {
      return { exit: 0, lines: [`${LINE} nothing to add.`, statusOf(ctx, read, now).line] };
    }
    const pushed = pushQueue(ctx, picked.sha, read.queue);
    if (pushed === 'lost') continue;
    if (pushed.error) return failed(pushed.error);
    const after = readOrigin(ctx);
    const status = after.error ? `${LINE} could not read the queue — ${after.error}.` : statusOf(ctx, after, now).line;
    return { exit: 0, lines: [`${LINE} added ${plural(picked.added, 'step')}.`, status] };
  }
  return failed(`the queue kept moving: ${MAX_ROUNDS} pushes lost their lease`);
}

/**
 * Rebases the queue at `tip` on `main` in a temporary worktree.
 * { sha } | { empty: true } | { files } on a conflict | { error }.
 */
function rebaseQueue(ctx, tip, main) {
  return inWorktree(ctx, tip, (dir) => {
    const rebased = git(ctx, ['rebase', '--quiet', main], dir);
    if (rebased.status !== 0) {
      const files = conflicted(ctx, dir);
      git(ctx, ['rebase', '--abort'], dir);
      return files.length > 0 ? { files } : { error: failure(rebased, 'git rebase') };
    }
    const sha = git(ctx, ['rev-parse', 'HEAD'], dir).stdout.trim();
    return sha === main ? { empty: true } : { sha };
  });
}

/** Brings the queue onto the main branch through its pull request. Returns { exit, lines }. */
export function land(root, { env = process.env, ref } = {}) {
  const ctx = open(root, env, ref);
  const failed = (reason) => ({ exit: 2, lines: [`${LINE} could not land — ${noStop(reason)}.`] });
  if (ctx.error) return failed(ctx.error);
  git(ctx, ['worktree', 'prune']);
  const nothing = { exit: 0, lines: [`${LINE} nothing to land.`] };

  let read;
  let steps;
  for (let round = 0; ; round += 1) {
    if (round >= MAX_ROUNDS) return failed(`the queue kept moving: ${MAX_ROUNDS} pushes lost their lease`);
    read = readOrigin(ctx);
    if (read.error) return failed(read.error);
    if (!read.queue) return nothing;
    steps = queuedSteps(ctx, read);
    if (steps.error) return failed(steps.error);
    if (steps.list.length === 0) return nothing;
    if (!ctx.github) {
      return failed(`origin is not on GitHub; open a pull request from ${ctx.branch} to main by hand`);
    }
    const behind = git(ctx, ['merge-base', '--is-ancestor', read.main, read.queue]).status !== 0;
    if (!behind) break;
    const rebased = rebaseQueue(ctx, read.queue, read.main);
    if (rebased.error) return failed(rebased.error);
    if (rebased.empty) return nothing;
    if (rebased.files) {
      return {
        exit: 3,
        lines: [
          `${LINE} the queue conflicts with the main branch in ${rebased.files.join(', ')}. Nothing was pushed.`,
          `${LINE} resolve it: git worktree add -b <branch> ../<repo>-paperwork-rebase origin/${ctx.branch}, there `
          + `git rebase origin/main and resolve, then git push --force-with-lease=${ctx.branch}:${read.queue} `
          + `origin HEAD:${ctx.branch}, and run paperwork.mjs land again.`,
        ],
      };
    }
    const pushed = pushQueue(ctx, rebased.sha, read.queue);
    if (pushed === 'lost') continue;
    if (pushed.error) return failed(pushed.error);
    read = { main: read.main, queue: rebased.sha };
    steps = queuedSteps(ctx, read);
    if (steps.error) return failed(steps.error);
    break;
  }

  const found = findPullRequests(ctx);
  if (found.error) return failed(found.error);
  let number = found.list[0]?.number;
  if (number === undefined) {
    const title = `paperwork: ${plural(steps.list.length, 'step')}`;
    const body = steps.list.map((s) => `- ${s.subject}`).join('\n');
    const opened = ghJson(ctx, ['api', '-X', 'POST', 'repos/{owner}/{repo}/pulls',
      '-f', `head=${ctx.branch}`, '-f', 'base=main', '-f', `title=${title}`, '-f', `body=${body}`]);
    if (opened.error) return failed(`the pull request could not be opened: ${opened.error}`);
    number = opened.value?.number;
    if (!Number.isInteger(number)) return failed('GitHub named no number for the pull request it opened');
  }
  const merge = autoMerge(ctx.root, { number, rebase: true }, { env: ctx.env });
  return {
    exit: merge.exit === 0 ? 0 : 1,
    lines: [
      `${LINE} ${merge.line}`,
      `${LINE} wait with main-status.mjs --pull-request ${number}; when it stops because the branch is behind, `
      + 'run paperwork.mjs land again.',
    ],
  };
}

const ranDirectly = (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (ranDirectly) {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts) {
    process.stderr.write(USAGE);
    process.exitCode = 2;
  } else {
    const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
    const root = top.status === 0 ? top.stdout.trim() : resolve(dirname(fileURLToPath(import.meta.url)), '../..');
    if (opts.command === 'status') {
      const status = paperworkStatus(root, { ref: opts.ref });
      process.stdout.write(`${status.line}\n`);
      process.exitCode = status.state === 'unknown' ? 2 : 0;
    } else {
      const result = (opts.command === 'add' ? add : land)(root, { ref: opts.ref });
      process.stdout.write(result.lines.map((l) => `${l}\n`).join(''));
      process.exitCode = result.exit;
    }
  }
}
