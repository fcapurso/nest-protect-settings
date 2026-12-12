#!/usr/bin/env node
// Shared machinery: no part of this file is project-owned.
/**
 * The merge token: one branch on `origin` that a session takes before it opens a pull
 * request, waits for while another session holds it, and releases once the main branch
 * has reported (framework/workflow.md, *The merge token*; decisions FW-049 and FW-063).
 *
 * The token is the branch tropis/merge-token. Its last commit sits on the empty tree and
 * its message names the holder (a branch, or git's user.name for a developer's hold), its
 * kind and when it was taken. The token is free when the branch does not exist or when its
 * last commit says `holder: none`; the branch is never deleted. Every command is git
 * alone (ls-remote, fetch, and a push with a lease), so it works where `gh` cannot write.
 * Only judging whether a holder went stale asks GitHub through `gh`, which reads: its
 * pull requests, its branch, and the main branch's run on its merge (decision FW-091).
 *
 * The same commit carries the line of sessions waiting for the token (decision FW-086),
 * one `waiting: <asked> <name>` line each after the holder's fields, first in line first,
 * `<asked>` being when that session last asked. A branch take that cannot have the token,
 * because it is held or because it is free but goes first to another, joins the end of
 * the line, or keeps its place there, refreshing its time once it is REFRESH_MINUTES
 * old. A free token goes only to the first name in the line, and taking removes the
 * taker from it. A name that has not asked for QUEUE_MINUTES leaves the line: readers
 * ignore it, and the next write drops it. A hold takes no place in the line and takes a
 * free token whatever it says. Release and break keep the line. A write to the line
 * copies the holder's fields unchanged, and staleness reads `taken`, never the commit's
 * date, so a waiter's push is never read as a new holder.
 *
 *   merge-token.mjs [status]                         who holds it, for how long; exit 0
 *   merge-token.mjs take [--holder <name>] [--hold]  exit 0 taken or already held by this
 *       [--interval <seconds>] [--timeout <minutes>] holder, 3 the holder turned stale, or
 *                                                    the --timeout (optional, no default)
 *                                                    passed, 2 it could not be taken
 *   merge-token.mjs take [--holder <name>] [--hold] --once
 *                                                    one check, for a session that wakes
 *                                                    itself on a schedule: as take, but
 *                                                    where take would wait it exits 5 with
 *                                                    `Still waiting: ...`, also when the
 *                                                    token is free but goes first to
 *                                                    another; not with --timeout
 *   merge-token.mjs release [--holder <name>] [--hold]  exit 0 released or free, 1 held by
 *                                                    another, 2 it could not be released
 *   merge-token.mjs break --holder <name>            as release, for whoever is named
 *
 * Every command also takes --ref <ref> (tests and live checks only): a branch under
 * refs/heads/, never the default branch. A take pushes with a lease on exactly the commit
 * it read (empty when there was no branch), so of two sessions only one succeeds; a
 * release pushes a free marker with the lease on the holder's commit. `none` is not a
 * holder name.
 *
 * next.mjs imports tokenStatus. Every line on stdout starts `Merge token:`, except the
 * `STOPPED:` line. Never runs gh unless origin is on GitHub.
 */
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { originOnGitHub, WORKFLOW } from './main-status.mjs';

export const TOKEN_REF = 'refs/heads/tropis/merge-token';
export const STALE_MINUTES = 30;
/** A waiter that has not asked for this long leaves the line. */
export const QUEUE_MINUTES = 45;
/** A waiter already in the line writes its time again only once it is this old. */
export const REFRESH_MINUTES = 10;
const LINE = 'Merge token:';
const FREE = 'none';
const REF_PATTERN = /^refs\/heads\/[A-Za-z0-9._/-]+$/;
const TAKEN_PATTERN = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;

const isTime = (text) => Boolean(text) && TAKEN_PATTERN.test(text) && !Number.isNaN(Date.parse(text));
const waitingLines = (waiting) => waiting.map(({ name, asked }) => `waiting: ${asked} ${name}\n`).join('');

/**
 * The commit message that names a holder. `taken` and each waiter's `asked` are ISO 8601
 * UTC strings; `waiting` is the line, first in line first.
 */
export function markerMessage({ holder, kind, taken, waiting = [] }) {
  return `merge token\n\nholder: ${holder}\nkind: ${kind}\ntaken: ${taken}\n${waitingLines(waiting)}`;
}

/** The commit message of a free token, keeping the line. */
export function freeMessage(waiting = []) {
  return `merge token\n\nholder: ${FREE}\n${waitingLines(waiting)}`;
}

/**
 * { holder, kind, taken, waiting? } from a marker message; null without a `holder:` line.
 * `waiting` is present only when the message names a waiter: `[{ name, asked }]` in
 * order, skipping a line whose time is not one or whose name is empty.
 */
export function parseMarker(message) {
  const text = String(message);
  const field = (name) => text.match(new RegExp(`^${name}: *(.*?) *$`, 'm'))?.[1];
  const holder = field('holder');
  if (!holder) return null;
  const taken = field('taken');
  const waiting = [...text.matchAll(/^waiting: *(\S+) +(.*?) *$/gm)]
    .filter(([, asked, name]) => isTime(asked) && name !== '')
    .map(([, asked, name]) => ({ name, asked }));
  return {
    holder,
    kind: field('kind') === 'hold' ? 'hold' : 'branch',
    taken: isTime(taken) ? taken : null,
    ...(waiting.length > 0 ? { waiting } : {}),
  };
}

/** The waiters that asked less than QUEUE_MINUTES before `nowMs`, in order. */
export function nextInLine(waiting, nowMs) {
  return (waiting ?? []).filter(({ asked }) => nowMs - Date.parse(asked) < QUEUE_MINUTES * 60000);
}

/**
 * Whether a held token has been abandoned: held by a branch for at least STALE_MINUTES
 * with no open pull request, no push in that time, and no main-branch run still going
 * for a pull request of the holder's that merged. `tipMinutes` is the age of the
 * branch's last commit, null when the branch does not exist. A hold is never stale.
 */
export function isStale({ kind, minutes, openPull, tipMinutes, mainRunPending = false }) {
  return kind === 'branch' && typeof minutes === 'number' && minutes >= STALE_MINUTES
    && !openPull && !mainRunPending && (tipMinutes === null || tipMinutes >= STALE_MINUTES);
}

const firstLine = (text) => String(text ?? '').split('\n').map((l) => l.trim()).find(Boolean);
const noStop = (text) => String(text).replace(/\.$/, '');
const isoSeconds = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });
const minutesSince = (ms, now) => Math.max(0, Math.floor((now() - ms) / 60000));

function git(ctx, args) {
  return spawnSync('git', args, { cwd: ctx.root, env: ctx.env, encoding: 'utf8' });
}

/** gh's exit status, stdout and stderr; `error` when it could not run. */
function gh(ctx, args) {
  const r = spawnSync('gh', args, { cwd: ctx.root, env: ctx.env, encoding: 'utf8', timeout: 30000 });
  if (r.error?.code === 'ENOENT') return { error: 'gh is not installed', stdout: '', stderr: '' };
  if (r.error) return { error: `gh could not run: ${r.error.message}`, stdout: '', stderr: '' };
  const failure = r.status === 0 ? undefined : (firstLine(r.stderr) ?? `gh exited ${r.status}`);
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, error: failure };
}

/** Whether a failed gh reply names this HTTP status, in its message or its JSON body. */
function namesHttp(r, code) {
  const text = `${r.stderr}\n${r.stdout}`;
  return text.includes(`HTTP ${code}`) || new RegExp(`"status"\\s*:\\s*"?${code}"?`).test(text);
}

const segments = (name) => name.split('/').map(encodeURIComponent).join('/');

/** Why a ref may not be the token, or undefined. The default branch is checked in `open`. */
function refRefusal(ref) {
  if (!REF_PATTERN.test(ref)) return '--ref must be a branch under refs/heads/';
  if (ref === 'refs/heads/main' || ref === 'refs/heads/master') return '--ref must not be the default branch';
  return undefined;
}

/**
 * The checkout and origin a command works against, or { error }. `github` is true when
 * origin is a GitHub repository, which only stale judging cares about.
 */
function open(root, env, ref = TOKEN_REF) {
  const refused = refRefusal(ref);
  if (refused) return { error: refused };
  const origin = originOnGitHub(root, env);
  if (origin.error === 'no remote named origin') return { error: origin.error };
  const head = spawnSync('git', ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD'], { cwd: root, env, encoding: 'utf8' });
  if (head.status === 0 && ref === `refs/heads/${head.stdout.trim().replace(/^refs\/remotes\/origin\//, '')}`) {
    return { error: '--ref must not be the default branch' };
  }
  return { root, env, ref, github: origin.error === undefined };
}

/**
 * { state: 'free', sha?, waiting } | { state: 'held', sha, holder, kind, taken, waiting,
 * known } | { error }. `waiting` is the line as written, stale entries included; `known`
 * is false when the message named no holder.
 */
function readMarker(ctx) {
  const listed = git(ctx, ['ls-remote', '--exit-code', 'origin', ctx.ref]);
  if (listed.status === 2) return { state: 'free', waiting: [] };
  if (listed.status !== 0) return { error: noStop(firstLine(listed.stderr) ?? 'git ls-remote failed') };
  const sha = listed.stdout.split(/\s+/)[0];
  const fetched = git(ctx, ['fetch', '--quiet', '--no-write-fetch-head', 'origin', ctx.ref]);
  if (fetched.status !== 0) return { error: noStop(firstLine(fetched.stderr) ?? 'git fetch failed') };
  const logged = git(ctx, ['log', '-1', '--format=%B', sha]);
  if (logged.status !== 0) return { error: noStop(firstLine(logged.stderr) ?? 'git log failed') };
  const parsed = parseMarker(logged.stdout);
  const marker = { waiting: [], ...(parsed ?? { holder: '(unknown)', kind: 'branch', taken: null }) };
  if (marker.holder === FREE) return { state: 'free', sha, waiting: marker.waiting };
  return { state: 'held', sha, known: parsed !== null, ...marker };
}

/** Writes the empty tree into the local object store; { tree } or { error }. */
function emptyTree(ctx) {
  const r = spawnSync('git', ['hash-object', '-t', 'tree', '--stdin', '-w'], {
    cwd: ctx.root, env: ctx.env, encoding: 'utf8', input: '',
  });
  return r.status === 0 ? { tree: r.stdout.trim() } : { error: noStop(firstLine(r.stderr) ?? 'git hash-object failed') };
}

/**
 * Pushes a new marker commit with the lease on `expected` (the commit that was read, or
 * empty for no branch). 'pushed' | 'lost' when another session moved the branch first,
 * before or during the push | { error }.
 */
function pushMarker(ctx, message, expected) {
  const found = emptyTree(ctx);
  if (found.error) return { error: found.error };
  const commit = git(ctx, ['commit-tree', found.tree, '-m', message]);
  if (commit.status !== 0) return { error: noStop(firstLine(commit.stderr) ?? 'git commit-tree failed') };
  const sha = commit.stdout.trim();
  const pushed = git(ctx, ['push', '--porcelain', `--force-with-lease=${ctx.ref}:${expected}`, 'origin', `${sha}:${ctx.ref}`]);
  if (pushed.status === 0) return 'pushed';
  // Two pushes that both pass the lease check can still race on the remote's ref update,
  // and the loser is told the ref `is at <sha> but expected <sha>`: a lost lease too.
  if (/stale info|already exists|fetch first|is at [0-9a-f]+ but expected/i.test(`${pushed.stdout}${pushed.stderr}`)) return 'lost';
  return { error: noStop(firstLine(pushed.stderr) ?? 'git push failed') };
}

/**
 * 'taken' | 'held' | { error } for one attempt, leasing on the free marker `read` found.
 * `waiting` is the line the new marker carries.
 */
function tryTake(ctx, read, holder, kind, waiting, now) {
  const result = pushMarker(ctx, markerMessage({ holder, kind, taken: isoSeconds(now()), waiting }), read.sha ?? '');
  if (result === 'pushed') return 'taken';
  return result === 'lost' ? 'held' : result;
}

/**
 * Puts `holder` at the end of the pruned `line`, or refreshes its time in place once it
 * is REFRESH_MINUTES old, rewriting the marker `read` found with its holder's fields
 * unchanged. 'kept' when nothing needed writing | 'pushed' | 'lost' | { error }.
 */
function joinLine(ctx, read, line, holder, now) {
  const at = now();
  const mine = line.findIndex((entry) => entry.name === holder);
  if (mine >= 0 && at - Date.parse(line[mine].asked) < REFRESH_MINUTES * 60000) return 'kept';
  const asked = isoSeconds(at);
  const waiting = mine >= 0
    ? line.map((entry, i) => (i === mine ? { name: holder, asked } : entry))
    : [...line, { name: holder, asked }];
  const message = read.state === 'free'
    ? freeMessage(waiting)
    : markerMessage({ holder: read.holder, kind: read.kind, taken: read.taken, waiting });
  return pushMarker(ctx, message, read.sha ?? '');
}

/** 'released' | 'stale' | { error } for one release of the marker at `sha`, keeping `line`. */
function tryRelease(ctx, sha, line) {
  const result = pushMarker(ctx, freeMessage(line), sha);
  if (result === 'pushed') return 'released';
  return result === 'lost' ? 'stale' : result;
}

/**
 * The holder name a command acts for, or { error }. `--holder` wins; then, with a hold,
 * git's user.name; otherwise the current branch.
 */
function holderFor(ctx, { holder, hold }) {
  if (holder === FREE) return { error: `--holder must not be ${FREE}, which marks a free token` };
  if (holder !== undefined) {
    return holder === '' || /[\r\n]/.test(holder) ? { error: '--holder must be one non-empty line' } : { holder };
  }
  const args = hold ? ['config', 'user.name'] : ['branch', '--show-current'];
  const r = git(ctx, args);
  const name = r.status === 0 ? r.stdout.trim() : '';
  return name === '' ? { error: 'cannot tell the holder here; pass --holder' } : { holder: name };
}

/**
 * Who holds the token, as one line.
 * @param {string} root the repository root
 * @returns {{ state: 'free' | 'held' | 'stale' | 'unknown', line: string }}
 */
export function tokenStatus(root, { env = process.env, now = Date.now, ref } = {}) {
  const ctx = open(root, env, ref);
  const unknown = (reason) => ({ state: 'unknown', line: `${LINE} could not tell — ${noStop(reason)}.` });
  if (ctx.error) return unknown(ctx.error);
  const marker = readMarker(ctx);
  if (marker.error) return unknown(marker.error);
  const line = nextInLine(marker.waiting, now());
  const waiting = line.length > 0 ? `; waiting: ${line.map((entry) => entry.name).join(', ')}` : '';
  if (marker.state === 'free') return { state: 'free', line: `${LINE} free${waiting}.` };
  const minutes = marker.taken === null ? null : minutesSince(Date.parse(marker.taken), now);
  const who = marker.kind === 'hold' ? `${marker.holder} (a hold)` : marker.holder;
  const held = `${LINE} held by ${who}${minutes === null ? '' : ` for ${minutes} min`}${waiting}`;
  if (judgeHolder(ctx, marker, now)) {
    return {
      state: 'stale',
      line: `${held} — stale: ${staleReason(ctx)}. ${breakAdvice(marker)}`,
    };
  }
  return { state: 'held', line: `${held}.` };
}

const staleReason = (ctx) => `${ctx.github ? 'no open pull request and no push' : 'no push'} for ${STALE_MINUTES} min`;
const breakAdvice = (marker) => `Break it only on the developer's word: node .tropis/scripts/merge-token.mjs break --holder ${marker.holder}`;

/**
 * Whether the held token is stale: a branch marker old enough, then the holder's pull
 * requests (GitHub only) and branch asked about. A hold, a marker with no readable time
 * and any error are never stale. Used by status and by take, so they agree.
 */
function judgeHolder(ctx, marker, now) {
  if (marker.kind !== 'branch' || marker.taken === null) return false;
  const minutes = minutesSince(Date.parse(marker.taken), now);
  if (minutes < STALE_MINUTES) return false;
  return ctx.github ? judgeStale(ctx, marker, minutes, now) : judgeStaleByGit(ctx, marker, minutes, now);
}

/**
 * Where origin is not on GitHub pull requests cannot be asked, so the branch alone
 * decides: no such branch on origin, or no push to it for STALE_MINUTES. Any error means
 * not stale.
 */
function judgeStaleByGit(ctx, marker, minutes, now) {
  const listed = git(ctx, ['ls-remote', '--exit-code', 'origin', `refs/heads/${marker.holder}`]);
  let tipMinutes = null;
  if (listed.status !== 2) {
    if (listed.status !== 0) return false;
    const sha = listed.stdout.split(/\s+/)[0];
    const fetched = git(ctx, ['fetch', '--quiet', '--no-write-fetch-head', 'origin', sha]);
    if (fetched.status !== 0) return false;
    const logged = git(ctx, ['log', '-1', '--format=%ct', sha]);
    const seconds = Number(logged.stdout.trim());
    if (logged.status !== 0 || !Number.isFinite(seconds)) return false;
    tipMinutes = minutesSince(seconds * 1000, now);
  }
  return isStale({ kind: marker.kind, minutes, openPull: false, tipMinutes });
}

/** Asks GitHub about the holder's pull requests and branch; any error means not stale. */
function judgeStale(ctx, marker, minutes, now) {
  const pulls = gh(ctx, ['api', 'repos/{owner}/{repo}/pulls?state=open&per_page=100']);
  if (pulls.error) return false;
  let list;
  try {
    list = JSON.parse(pulls.stdout);
  } catch {
    return false;
  }
  if (!Array.isArray(list)) return false;
  const openPull = list.some((pull) => pull?.head?.ref === marker.holder);
  const branch = gh(ctx, ['api', `repos/{owner}/{repo}/branches/${segments(marker.holder)}`]);
  let tipMinutes = null;
  if (branch.error) {
    if (!namesHttp(branch, 404)) return false;
  } else {
    try {
      const date = Date.parse(JSON.parse(branch.stdout).commit.commit.committer.date);
      if (Number.isNaN(date)) return false;
      tipMinutes = minutesSince(date, now);
    } catch {
      return false;
    }
  }
  const judged = { kind: marker.kind, minutes, openPull, tipMinutes };
  if (!isStale(judged)) return false;
  return isStale({ ...judged, mainRunPending: mainRunPending(ctx, marker, now) });
}

/**
 * Whether the holder is waiting for the main branch's run on its own merge, as the
 * merge sequence has it do before releasing: a pull request from the holder's branch
 * merged at or after `taken`, and the push run of WORKFLOW on its merge commit not yet
 * completed, or not yet listed within STALE_MINUTES of the merge. An error in either
 * read means not pending, so the holder is judged as it was before this was asked.
 */
function mainRunPending(ctx, marker, now) {
  const closed = gh(ctx, ['api', 'repos/{owner}/{repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100']);
  if (closed.error) return false;
  let list;
  try {
    list = JSON.parse(closed.stdout);
  } catch {
    return false;
  }
  if (!Array.isArray(list)) return false;
  const taken = Date.parse(marker.taken);
  const merged = list
    .filter((pull) => pull?.head?.ref === marker.holder && typeof pull.merge_commit_sha === 'string'
      && typeof pull.merged_at === 'string' && Date.parse(pull.merged_at) >= taken)
    .sort((a, b) => Date.parse(b.merged_at) - Date.parse(a.merged_at))[0];
  if (!merged) return false;
  const runs = gh(ctx, ['api',
    `repos/{owner}/{repo}/actions/workflows/${WORKFLOW}/runs?head_sha=${merged.merge_commit_sha}&event=push&per_page=100`]);
  if (runs.error) return false;
  let found;
  try {
    found = JSON.parse(runs.stdout).workflow_runs;
  } catch {
    return false;
  }
  if (!Array.isArray(found)) return false;
  if (found.length === 0) return minutesSince(Date.parse(merged.merged_at), now) < STALE_MINUTES;
  return found.some((run) => run?.status !== 'completed');
}

/**
 * Takes the token, waiting while another holds it or while it goes first to another
 * waiter. A branch take joins the line while it waits; a hold never does.
 * @returns {Promise<{ exit: number, line: string }>}
 */
export async function take(root, {
  env = process.env, ref, holder, hold = false, intervalMs = 30000, timeoutMs = Infinity, once = false,
  now = Date.now, sleep: pause = sleep,
} = {}) {
  const ctx = open(root, env, ref);
  const failed = (reason) => ({ exit: 2, line: `${LINE} could not take — ${noStop(reason)}.` });
  if (ctx.error) return failed(ctx.error);
  const who = holderFor(ctx, { holder, hold });
  if (who.error) return failed(who.error);
  const kind = hold ? 'hold' : 'branch';
  const deadline = now() + timeoutMs;
  let readErrors = 0;
  let takeErrors = 0;
  let said = false;
  const say = (why) => {
    if (said) return;
    const limit = Number.isFinite(timeoutMs) ? ` (at most ${timeoutMs / 60000} min)` : '';
    process.stderr.write(`merge-token: ${why}; asking every ${intervalMs / 1000} s${limit}\n`);
    said = true;
  };
  /** Joins the line or keeps its place: 'again' to read again at once, or a { exit, line } to return. */
  const queue = (marker, line) => {
    if (hold || (marker.state === 'held' && !marker.known)) return undefined;
    const joined = joinLine(ctx, marker, line, who.holder, now);
    if (joined === 'lost') return 'again';
    if (joined.error) {
      takeErrors += 1;
      if (takeErrors >= 3) return failed(joined.error);
      return undefined;
    }
    if (joined === 'pushed') takeErrors = 0;
    return undefined;
  };
  for (;;) {
    const marker = readMarker(ctx);
    if (marker.error) {
      readErrors += 1;
      if (readErrors >= 3) return failed(marker.error);
      await pause(intervalMs);
      continue;
    }
    readErrors = 0;
    if (marker.state === 'held' && marker.holder === who.holder) {
      return { exit: 0, line: `${LINE} already held by ${who.holder}; keeping it.` };
    }
    const line = nextInLine(marker.waiting, now());
    if (marker.state === 'held') {
      const queued = queue(marker, line);
      if (queued === 'again') continue;
      if (queued) return queued;
      if (once && !judgeHolder(ctx, marker, now)) {
        return { exit: 5, line: `Still waiting: the merge token is held by ${marker.holder}.` };
      }
      if (now() >= deadline) return { exit: 3, line: `STOPPED: waiting for the token, held by ${marker.holder}` };
      if (judgeHolder(ctx, marker, now)) {
        return {
          exit: 3,
          line: `STOPPED: waiting for the token, held by ${marker.holder}, which is stale — ${staleReason(ctx)}. ${breakAdvice(marker)}`,
        };
      }
      say(`held by ${marker.holder}; waiting until it is free or turns stale`);
      await pause(intervalMs);
      continue;
    }
    const first = line[0]?.name;
    if (!hold && first !== undefined && first !== who.holder) {
      const queued = queue(marker, line);
      if (queued === 'again') continue;
      if (queued) return queued;
      if (once) return { exit: 5, line: `Still waiting: the merge token is free and goes first to ${first}.` };
      if (now() >= deadline) return { exit: 3, line: `STOPPED: waiting for the token, which goes first to ${first}` };
      say(`free, but it goes first to ${first}; waiting for its turn`);
      await pause(intervalMs);
      continue;
    }
    const rest = line.filter((entry) => entry.name !== who.holder);
    const attempt = tryTake(ctx, marker, who.holder, kind, rest, now);
    if (attempt === 'taken') return { exit: 0, line: `${LINE} taken by ${who.holder}.` };
    if (attempt === 'held') {
      takeErrors = 0;
      continue;
    }
    // The create may have succeeded without telling us: the next read decides.
    takeErrors += 1;
    if (takeErrors >= 3) return failed(attempt.error);
    await pause(intervalMs);
  }
}

/** Shared by release and break: acts for `holder`, whoever that is. */
function relinquish(root, { env, ref, holder, hold }, words) {
  const ctx = open(root, env, ref);
  const failed = (reason) => ({ exit: 2, line: `${LINE} could not ${words.verb} — ${noStop(reason)}.` });
  if (ctx.error) return failed(ctx.error);
  const who = holderFor(ctx, { holder, hold });
  if (who.error) return failed(who.error);
  const report = (marker) => (marker.state === 'free'
    ? { exit: 0, line: `${LINE} free — nothing to ${words.verb}.` }
    : { exit: 1, line: `${LINE} held by ${marker.holder}, not ${who.holder}; ${words.left}.` });
  const marker = readMarker(ctx);
  if (marker.error) return failed(marker.error);
  if (marker.state === 'free' || marker.holder !== who.holder) return report(marker);
  const result = tryRelease(ctx, marker.sha, nextInLine(marker.waiting, Date.now()));
  if (result === 'stale') {
    const again = readMarker(ctx);
    if (again.error) return failed(again.error);
    if (again.state === 'free' || again.holder !== who.holder) return report(again);
    return failed('the token changed while it was being released');
  }
  if (result.error) return failed(result.error);
  return {
    exit: 0,
    line: words.verb === 'break'
      ? `${LINE} broken — it was held by ${who.holder}.`
      : `${LINE} released by ${who.holder}.`,
  };
}

/** Releases the token for its holder only. Returns { exit, line }. */
export function release(root, { env = process.env, ...options } = {}) {
  return relinquish(root, { env, ...options }, { verb: 'release', left: 'left as it is' });
}

/** Releases the token for whoever `holder` names. Returns { exit, line }. */
export function breakToken(root, { env = process.env, ...options } = {}) {
  return relinquish(root, { env, ...options }, { verb: 'break', left: 'not broken' });
}

const USAGE = 'usage: merge-token.mjs [status | take | release | break --holder <name>] [--holder <name>] [--hold] '
  + '[--interval <seconds>] [--timeout <minutes>] [--once] [--ref <ref>]\n';

/** The options the command line asks for, or null when it is not understood. */
function parseArgs(argv) {
  const opts = { command: 'status', intervalMs: 30000, timeoutMs: Infinity, hold: false };
  const rest = [...argv];
  if (rest[0] && !rest[0].startsWith('-')) opts.command = rest.shift();
  if (!['status', 'take', 'release', 'break'].includes(opts.command)) return null;
  while (rest.length > 0) {
    const flag = rest.shift();
    if (flag === '--hold') {
      opts.hold = true;
      continue;
    }
    if (flag === '--once') {
      opts.once = true;
      continue;
    }
    const value = rest.shift();
    if (value === undefined) return null;
    if (flag === '--holder') opts.holder = value;
    else if (flag === '--interval' && value !== '' && Number(value) >= 0) opts.intervalMs = Number(value) * 1000;
    else if (flag === '--timeout' && value !== '' && Number(value) >= 0) opts.timeoutMs = Number(value) * 60000;
    else if (flag === '--ref') {
      if (refRefusal(value)) return null;
      opts.ref = value;
    } else return null;
  }
  if (opts.command === 'break' && opts.holder === undefined) return null;
  if (opts.once && (opts.command !== 'take' || Number.isFinite(opts.timeoutMs))) return null;
  return opts;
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
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  const root = top.status === 0 ? top.stdout.trim() : resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const opts = parseArgs(process.argv.slice(2));
  if (!opts) {
    process.stderr.write(USAGE);
    process.exitCode = 2;
  } else if (opts.command === 'status') {
    process.stdout.write(`${tokenStatus(root, { ref: opts.ref }).line}\n`);
  } else {
    const run = { take, release, break: breakToken }[opts.command];
    const result = await run(root, opts);
    process.stdout.write(`${result.line}\n`);
    process.exitCode = result.exit;
  }
}
