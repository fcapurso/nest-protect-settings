#!/usr/bin/env node
// Shared machinery: no part of this file is project-owned.
/**
 * The stage lock: a stage that uses something every pipeline run shares, one test account
 * or one site, runs the commands that use it under a lock on `origin`, so two runs take
 * turns (decision FW-098; templates/README.md, *The pipeline*).
 *
 * The lock for <name> is the branch tropis/stage-lock/<name>. Its last commit sits on the
 * empty tree and its message carries the state:
 *
 *   stage lock <name>
 *
 *   holder: <holder>
 *   taken: <ISO 8601 UTC, seconds>
 *   heartbeat: <ISO 8601 UTC, seconds>
 *   gave-up: <run id>                  zero or more, oldest first
 *
 * Free is `holder: none`, with no taken or heartbeat, keeping its gave-up lines. A branch
 * that does not exist is free with an empty list; one whose message names no holder is
 * held by (unknown) with no heartbeat, which is stale. Every write is a new commit pushed
 * with --force-with-lease on the commit that was read (empty for no branch), so of two
 * writers only one wins and the other reads again; the branch is never deleted.
 *
 *   stage-lock.mjs run <name> [options] -- <command> [args...]
 *       Takes the lock, runs the command, and releases it. While the command runs the
 *       holder pushes a heartbeat every HEARTBEAT_SECONDS. A waiter breaks a lock whose
 *       heartbeat is STALE_MINUTES old, because a cancelled job's processes are killed
 *       without any cleanup. A run that cannot have the lock within --wait gives up and
 *       lists GITHUB_RUN_ID on the lock; the release first re-runs the failed jobs of every
 *       listed run through `gh api` (needs actions: write), then frees the lock keeping
 *       the runs GitHub refused.
 *   stage-lock.mjs status <name>         one line: free, or who holds it and how fresh
 *
 * Options:
 *   --holder <name>        default: `run <GITHUB_RUN_ID> attempt <GITHUB_RUN_ATTEMPT> job
 *                          <GITHUB_JOB>` in Actions, else `local <pid>`; never `none`
 *   --interval <seconds>   how often a waiter reads the lock (default 15)
 *   --wait <minutes>       how long a run waits before it gives up (default 2; 0 allowed)
 *   --heartbeat <seconds>  tests only: replaces HEARTBEAT_SECONDS
 *   --stale <seconds>      tests only: replaces STALE_MINUTES * 60
 *
 * Exit: run exits with the command's status (128 + the signal number for a command a
 * signal killed); 2 refused or the lock unreachable, without running the command; 3 gave
 * up; 4 the lock was broken under it, and the command was stopped. status exits 0, or 2
 * when the lock cannot be read. <name> is lower-case letters, digits and hyphens, starting
 * with a letter, at most 40 characters. Imports Node built-ins only: a stage job runs it
 * without installing .tropis/'s packages.
 */
import { spawn, spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { constants } from 'node:os';
import { fileURLToPath } from 'node:url';

export const STALE_MINUTES = 5;
export const HEARTBEAT_SECONDS = 60;
export const NAME_PATTERN = /^[a-z][a-z0-9-]{0,39}$/;
const FREE = 'none';
const UNKNOWN = '(unknown)';
const DEFAULT_INTERVAL_SECONDS = 15;
const DEFAULT_WAIT_MINUTES = 2;
const FAILURES_BEFORE_REPORT = 3;
const READ_ATTEMPTS = 5;
// A runner may have no git identity; the lock's commits name nobody.
const IDENTITY = ['-c', 'user.name=Tropis stage lock', '-c', 'user.email=stage-lock@example.com'];
const TIME_PATTERN = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;
const NEEDS_WRITE = 'A stage that takes a lock needs contents: write from the workflow that calls the pipeline.';
const USAGE = 'usage: stage-lock.mjs run <name> [--holder <name>] [--interval <seconds>] [--wait <minutes>] '
  + '[--heartbeat <seconds>] [--stale <seconds>] -- <command> [args...]\n'
  + '       stage-lock.mjs status <name> [--stale <seconds>]\n';

export const lockRef = (name) => `refs/heads/tropis/stage-lock/${name}`;

const isTime = (text) => Boolean(text) && TIME_PATTERN.test(text) && !Number.isNaN(Date.parse(text));
const isoSeconds = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const firstLine = (text) => String(text ?? '').split('\n').map((l) => l.trim()).find(Boolean);
const noStop = (text) => String(text).replace(/\.$/, '');
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });
const minutesOf = (ms) => Math.max(0, Math.floor(ms / 60000));

/**
 * The commit message for a lock. A free lock (`holder: none`) carries only its list;
 * a held one carries `taken` and `heartbeat`, ISO 8601 UTC strings.
 */
export function lockMessage({ name, holder, taken, heartbeat, gaveUp = [] }) {
  const list = gaveUp.map((id) => `gave-up: ${id}\n`).join('');
  if (holder === FREE) return `stage lock ${name}\n\nholder: ${FREE}\n${list}`;
  return `stage lock ${name}\n\nholder: ${holder}\ntaken: ${taken}\nheartbeat: ${heartbeat}\n${list}`;
}

/**
 * { holder, taken, heartbeat, gaveUp, known } from a lock's message. Without a `holder:`
 * line the holder is (unknown) with no heartbeat, and `known` is false. A time that is
 * not one reads as null.
 */
export function parseLock(message) {
  const text = String(message);
  const field = (name) => text.match(new RegExp(`^${name}: *(.*?) *$`, 'm'))?.[1];
  const holder = field('holder');
  const gaveUp = [...text.matchAll(/^gave-up: *(\S+) *$/gm)].map((m) => m[1]);
  if (!holder) return { holder: UNKNOWN, taken: null, heartbeat: null, gaveUp, known: false };
  const taken = field('taken');
  const heartbeat = field('heartbeat');
  return {
    holder,
    taken: isTime(taken) ? taken : null,
    heartbeat: isTime(heartbeat) ? heartbeat : null,
    gaveUp,
    known: true,
  };
}

function git(ctx, args) {
  return spawnSync('git', args, { cwd: ctx.root, env: ctx.env, encoding: 'utf8' });
}

/** The repository and lock a command works against, or { error }. */
function open(name, env) {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { env, encoding: 'utf8' });
  if (top.status !== 0) return { error: 'not inside a git repository' };
  const ctx = { root: top.stdout.trim(), env, name, ref: lockRef(name) };
  if (git(ctx, ['remote', 'get-url', 'origin']).status !== 0) return { error: 'no remote named origin' };
  return ctx;
}

/**
 * { sha, free, holder, taken, heartbeat, gaveUp } as origin has it now, or { error }.
 * Another run can move the branch between the listing and the fetch. A lock commit has no
 * parent, so the listed one is then never fetched, and the read starts again.
 */
function readLock(ctx) {
  for (let attempt = 0; attempt < READ_ATTEMPTS; attempt += 1) {
    const listed = git(ctx, ['ls-remote', '--exit-code', 'origin', ctx.ref]);
    if (listed.status === 2) return { sha: '', free: true, holder: FREE, gaveUp: [] };
    if (listed.status !== 0) return { error: noStop(firstLine(listed.stderr) ?? 'git ls-remote failed') };
    const sha = listed.stdout.split(/\s+/)[0];
    const fetched = git(ctx, ['fetch', '--quiet', '--no-write-fetch-head', 'origin', ctx.ref]);
    if (fetched.status !== 0) return { error: noStop(firstLine(fetched.stderr) ?? 'git fetch failed') };
    if (git(ctx, ['cat-file', '-e', `${sha}^{commit}`]).status !== 0) continue;
    const logged = git(ctx, ['log', '-1', '--format=%B', sha]);
    if (logged.status !== 0) return { error: noStop(firstLine(logged.stderr) ?? 'git log failed') };
    const parsed = parseLock(logged.stdout);
    return { sha, free: parsed.holder === FREE, ...parsed };
  }
  return { error: 'the lock kept moving while it was read' };
}

/**
 * Pushes a new lock commit with the lease on `expected` (the commit read, or '' for no
 * branch). { pushed: sha } | 'lost' when another writer moved the branch first | { error }.
 */
function pushLock(ctx, fields, expected) {
  const tree = spawnSync('git', ['hash-object', '-t', 'tree', '--stdin', '-w'], {
    cwd: ctx.root, env: ctx.env, encoding: 'utf8', input: '',
  });
  if (tree.status !== 0) return { error: noStop(firstLine(tree.stderr) ?? 'git hash-object failed') };
  const commit = git(ctx, [...IDENTITY, 'commit-tree', tree.stdout.trim(), '-m', lockMessage({ name: ctx.name, ...fields })]);
  if (commit.status !== 0) return { error: noStop(firstLine(commit.stderr) ?? 'git commit-tree failed') };
  const sha = commit.stdout.trim();
  const pushed = git(ctx, ['push', '--porcelain', `--force-with-lease=${ctx.ref}:${expected}`, 'origin', `${sha}:${ctx.ref}`]);
  if (pushed.status === 0) return { pushed: sha };
  // A lost lease also exits non-zero; only its output tells it from a refusal. Two
  // pushes that both pass the lease check can still race on the remote's ref update, and
  // the loser is told the ref `is at <sha> but expected <sha>`: that is a lost lease too.
  const said = `${pushed.stdout}${pushed.stderr}`;
  if (/stale info|already exists|fetch first|is at [0-9a-f]+ but expected/i.test(said)) return 'lost';
  return { error: noStop(firstLine(pushed.stderr) ?? 'git push failed') };
}

function holderName(given, env) {
  if (given !== undefined) return given;
  if (env.GITHUB_RUN_ID) {
    return `run ${env.GITHUB_RUN_ID} attempt ${env.GITHUB_RUN_ATTEMPT ?? '?'} job ${env.GITHUB_JOB ?? '?'}`;
  }
  return `local ${process.pid}`;
}

const say = (name, text) => process.stderr.write(`Stage lock ${name}: ${text}\n`);

/**
 * Takes the lock. { taken: sha, gaveUp } | { exit, line }. Never breaks a fresh lock,
 * however long it waits.
 */
async function take(ctx, opts, holder) {
  const unreachable = (error) => ({ exit: 2, line: `could not reach the lock: ${error}. ${NEEDS_WRITE}` });
  const deadline = Date.now() + opts.waitMs;
  for (;;) {
    const read = readLock(ctx);
    if (read.error) return unreachable(read.error);
    const now = Date.now();
    const age = read.heartbeat ? now - Date.parse(read.heartbeat) : Infinity;
    if (read.free || age >= opts.staleMs) {
      const fields = { holder, taken: isoSeconds(now), heartbeat: isoSeconds(now), gaveUp: read.gaveUp };
      const result = pushLock(ctx, fields, read.sha);
      if (result === 'lost') continue;
      if (result.error) return unreachable(result.error);
      if (!read.free) {
        say(ctx.name, read.heartbeat
          ? `broke the lock held by ${read.holder}, whose heartbeat is ${minutesOf(age)} minutes old.`
          : `broke the lock held by ${read.holder}, which records no heartbeat.`);
      }
      return { taken: result.pushed, fields };
    }
    if (now >= deadline) {
      const waited = `gave up after ${opts.waitMinutes} minutes; held by ${read.holder}.`;
      const run = ctx.env.GITHUB_RUN_ID;
      if (!run) return { exit: 3, line: `${waited} Nothing is listed: no GITHUB_RUN_ID.` };
      const line = `${waited} Run ${run} is listed on the lock, and whoever releases it re-runs this run's failed jobs.`;
      if (read.gaveUp.includes(run)) return { exit: 3, line };
      const listed = pushLock(ctx, {
        holder: read.holder, taken: read.taken, heartbeat: read.heartbeat, gaveUp: [...read.gaveUp, run],
      }, read.sha);
      if (listed === 'lost') continue;
      if (listed.error) return unreachable(listed.error);
      return { exit: 3, line };
    }
    await sleep(Math.min(opts.intervalMs, deadline - now));
  }
}

/**
 * One heartbeat. Updates `held` (sha and fields) in place. Returns null, or the holder
 * that broke the lock.
 */
function beat(ctx, held) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const fields = { ...held.fields, heartbeat: isoSeconds(Date.now()) };
    const result = pushLock(ctx, fields, held.sha);
    if (result !== 'lost' && result.error) return { error: result.error };
    if (result !== 'lost') {
      held.sha = result.pushed;
      held.fields = fields;
      return null;
    }
    const read = readLock(ctx);
    if (read.error) return { error: read.error };
    if (read.holder !== held.fields.holder) return { brokenBy: read.holder };
    // A waiter listed itself: keep its entry and push again on its commit.
    held.sha = read.sha;
    held.fields = { ...held.fields, gaveUp: read.gaveUp };
  }
  return { error: 'the lock kept moving under the heartbeat' };
}

/** Re-runs the listed runs; the ids that stay listed. */
function rerunListed(ctx, ids) {
  if (ids.length === 0) return [];
  const repo = ctx.env.GITHUB_REPOSITORY;
  if (!repo) {
    say(ctx.name, `did not re-run ${ids.join(', ')}: no GITHUB_REPOSITORY. They stay listed.`);
    return ids;
  }
  const stay = [];
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i];
    const r = spawnSync('gh', ['api', '-X', 'POST', `repos/${repo}/actions/runs/${id}/rerun-failed-jobs`], {
      cwd: ctx.root, env: ctx.env, encoding: 'utf8', timeout: 30000,
    });
    if (r.error?.code === 'ENOENT') {
      say(ctx.name, `did not re-run ${ids.slice(i).join(', ')}: gh is not installed. They stay listed.`);
      return [...stay, ...ids.slice(i)];
    }
    if (r.status === 0) continue;
    const text = `${r.stderr ?? ''}\n${r.stdout ?? ''}`;
    if (/HTTP 404/.test(text) || /"status"\s*:\s*"?404"?/.test(text)) continue;
    stay.push(id);
    const reason = noStop(firstLine(r.stderr) ?? (r.error ? r.error.message : `gh exited ${r.status}`));
    say(ctx.name, `could not re-run run ${id}: ${reason}. It stays listed; re-running it needs actions: write.`);
  }
  return stay;
}

/** Re-runs the listed runs, then frees the lock keeping those that stay. Reports, never throws. */
function release(ctx, held) {
  const listed = held.fields.gaveUp;
  const stay = rerunListed(ctx, listed);
  let expected = held.sha;
  let keep = stay;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const result = pushLock(ctx, { holder: FREE, gaveUp: keep }, expected);
    if (result !== 'lost' && result.error) {
      say(ctx.name, `could not release the lock: ${result.error}. The next run breaks it once its heartbeat is ${STALE_MINUTES} minutes old.`);
      return;
    }
    if (result !== 'lost') return;
    const read = readLock(ctx);
    if (read.error) {
      say(ctx.name, `could not release the lock: ${read.error}. The next run breaks it once its heartbeat is ${STALE_MINUTES} minutes old.`);
      return;
    }
    if (read.holder !== held.fields.holder) return;
    const added = read.gaveUp.filter((id) => !listed.includes(id) && !keep.includes(id));
    keep = [...keep, ...added];
    expected = read.sha;
  }
  say(ctx.name, 'could not release the lock: it kept moving. '
    + `The next run breaks it once its heartbeat is ${STALE_MINUTES} minutes old.`);
}

/** Runs the command under the held lock; the exit status `run` ends with. */
function hold(ctx, opts, held) {
  return new Promise((done) => {
    let child;
    let brokenBy = null;
    let failures = 0;
    let finished = false;
    const forward = (signal) => { if (child && child.exitCode === null) child.kill(signal); };
    const onInt = () => forward('SIGINT');
    const onTerm = () => forward('SIGTERM');
    const timer = setInterval(() => {
      if (finished || brokenBy) return;
      const outcome = beat(ctx, held);
      if (outcome === null) {
        failures = 0;
      } else if (outcome.brokenBy) {
        brokenBy = outcome.brokenBy;
        clearInterval(timer);
        forward('SIGTERM');
      } else {
        failures += 1;
        if (failures >= FAILURES_BEFORE_REPORT) {
          say(ctx.name, `the heartbeat failed ${failures} times in a row: ${outcome.error}. The command goes on.`);
        }
      }
    }, opts.heartbeatMs);
    const finish = (status) => {
      if (finished) return;
      finished = true;
      clearInterval(timer);
      process.off('SIGINT', onInt);
      process.off('SIGTERM', onTerm);
      if (brokenBy) {
        say(ctx.name, `the lock was broken by ${brokenBy} while the command ran; stopped it.`);
        done(4);
        return;
      }
      release(ctx, held);
      done(status);
    };
    process.on('SIGINT', onInt);
    process.on('SIGTERM', onTerm);
    child = spawn(opts.command[0], opts.command.slice(1), { stdio: 'inherit' });
    child.on('error', (error) => {
      say(ctx.name, `could not run ${opts.command[0]}: ${error.message}.`);
      finish(127);
    });
    child.on('exit', (code, signal) => {
      finish(code ?? 128 + (constants.signals[signal] ?? 0));
    });
  });
}

/** The parsed command line, or null to print the usage. */
export function parseArgs(argv) {
  const [command, name, ...rest] = argv;
  if (!['run', 'status'].includes(command) || name === undefined) return null;
  const opts = {
    command: undefined,
    name,
    sub: command,
    intervalMs: DEFAULT_INTERVAL_SECONDS * 1000,
    waitMinutes: DEFAULT_WAIT_MINUTES,
    heartbeatMs: HEARTBEAT_SECONDS * 1000,
    staleMs: STALE_MINUTES * 60000,
  };
  const number = (value) => (value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0
    ? Number(value) : null);
  while (rest.length > 0) {
    const flag = rest.shift();
    if (flag === '--' && command === 'run') {
      opts.command = rest.splice(0);
      break;
    }
    const value = rest.shift();
    if (flag === '--holder' && command === 'run' && value !== undefined) {
      opts.holder = value;
      continue;
    }
    const n = number(value);
    if (n === null) return null;
    if (flag === '--stale' && n > 0) opts.staleMs = n * 1000;
    else if (command !== 'run') return null;
    else if (flag === '--interval' && n > 0) opts.intervalMs = n * 1000;
    else if (flag === '--wait') opts.waitMinutes = n;
    else if (flag === '--heartbeat' && n > 0) opts.heartbeatMs = n * 1000;
    else return null;
  }
  if (command === 'run' && (!opts.command || opts.command.length === 0)) return null;
  opts.waitMs = opts.waitMinutes * 60000;
  return opts;
}

/** Checks the name and holder; a refusal line, or undefined. */
function refusal(opts) {
  if (!NAME_PATTERN.test(opts.name)) {
    return `the name must be lower-case letters, digits and hyphens, starting with a letter, at most 40 characters: ${opts.name}`;
  }
  if (opts.holder !== undefined && (opts.holder === FREE || opts.holder === '' || /[\r\n]/.test(opts.holder))) {
    return `--holder must be one non-empty line other than ${FREE}, which marks a free lock`;
  }
  return undefined;
}

/** One line on who holds the lock; { exit, line }. */
export function lockStatus(name, { env = process.env, staleMs = STALE_MINUTES * 60000, now = Date.now } = {}) {
  const ctx = open(name, env);
  if (ctx.error) return { exit: 2, line: `Stage lock ${name}: could not read the lock: ${ctx.error}.` };
  const read = readLock(ctx);
  if (read.error) return { exit: 2, line: `Stage lock ${name}: could not read the lock: ${read.error}.` };
  const list = read.gaveUp.length > 0 ? ` Listed to re-run: ${read.gaveUp.join(', ')}.` : '';
  if (read.free) return { exit: 0, line: `Stage lock ${name}: free.${list}` };
  const since = read.taken ?? 'an unknown time';
  if (!read.heartbeat) {
    return { exit: 0, line: `Stage lock ${name}: held by ${read.holder} since ${since}, no heartbeat, stale.${list}` };
  }
  const age = now() - Date.parse(read.heartbeat);
  const stale = age >= staleMs ? ', stale' : '';
  return { exit: 0, line: `Stage lock ${name}: held by ${read.holder} since ${since}, heartbeat ${minutesOf(age)} minutes ago${stale}.${list}` };
}

/** The whole `run` command; its exit status. */
export async function runLocked(opts, env = process.env) {
  const ctx = open(opts.name, env);
  if (ctx.error) {
    say(opts.name, `${ctx.error}.`);
    return 2;
  }
  const holder = holderName(opts.holder, env);
  const taken = await take(ctx, opts, holder);
  if (taken.exit !== undefined) {
    say(opts.name, taken.line);
    return taken.exit;
  }
  return hold(ctx, opts, { sha: taken.taken, fields: taken.fields });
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
  const refused = opts ? refusal(opts) : undefined;
  if (!opts) {
    process.stderr.write(USAGE);
    process.exitCode = 2;
  } else if (refused) {
    say(opts.name, `${refused}.`);
    process.exitCode = 2;
  } else if (opts.sub === 'status') {
    const result = lockStatus(opts.name, { staleMs: opts.staleMs });
    process.stdout.write(`${result.line}\n`);
    process.exitCode = result.exit;
  } else {
    process.exitCode = await runLocked(opts);
  }
}
