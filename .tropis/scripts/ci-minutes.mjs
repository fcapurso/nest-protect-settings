#!/usr/bin/env node
// Shared machinery: no part of this file is project-owned.
/**
 * Says what the pipeline cost per merged pull request over a window of dates, asking
 * GitHub through `gh`.
 *
 *   node .tropis/scripts/ci-minutes.mjs <from> <to> [--compare <from> <to>]
 *
 * Dates are YYYY-MM-DD in UTC, both ends included. Read-only.
 *
 * Method. Every run created in the window counts — pull request runs, pushes to the main
 * branch, closes, schedules, runs started by hand — and the divisor is the number of
 * pull requests into the default branch whose merged_at falls in the window: the cost of
 * landing work, the runs of pull requests that never merged included. Runs are not
 * attributed to pull requests, since a fork's run names none, a push run names a commit
 * and a scheduled run belongs to none. Runs are listed one day at a time, because GitHub
 * answers at most 1,000 runs for a query on `created`; each run's jobs are listed with
 * filter=all, which holds the jobs of every attempt, and each runner is kept once, by the
 * job's name, start, end and runner: a re-run attempt lists copies of the jobs it did not
 * run again, under ids of their own. A job bills its time rounded up to a whole minute,
 * as GitHub bills it; a job with no time, or whose completion precedes its start (a
 * skipped job, on GitHub), bills none.
 * Minutes are counted as on a Linux runner: the multipliers for Windows and macOS
 * runners are not applied. On a public repository GitHub bills none of it, and the
 * output says the figures are what the same runs would bill on a private one.
 *
 * Every list is read page by page (per_page=100), never with --paginate, which some agent
 * sessions refuse. Each gh call is tried up to 3 times, pausing 2 s and then 4 s between
 * tries; CI_MINUTES_RETRY_MS sets the first pause (the second is double it), so a test
 * can set it to 0. gh not installed is not retried. gh is never run unless origin is on
 * GitHub.
 *
 * Exits: 0 printed, 1 could not tell (one line on stdout saying why), 2 command line not
 * understood (the usage on stderr).
 */
import { execFile, spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { originOnGitHub } from './main-status.mjs';

const USAGE = 'usage: node .tropis/scripts/ci-minutes.mjs <from> <to> [--compare <from> <to>]\n'
  + '  dates are YYYY-MM-DD, in UTC, both ends included\n';
const PER_PAGE = 100;
const TRIES = 3;
const GH_TIMEOUT_MS = 30000;
const JOB_CALLS_AT_ONCE = 8;
const DAY_MS = 86400000;

/** A thrown could-not-tell: its message is the reason. */
class CouldNotTell extends Error {}

const isDate = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

const windowOf = (from, to) => (isDate(from) && isDate(to) && from <= to ? { from, to } : null);

/**
 * The windows a command line asks for, or null when it is not understood.
 * @param {string[]} argv the arguments after the script
 * @returns {{ windows: { from: string, to: string }[] } | null}
 */
export function parseArgs(argv) {
  if (argv.length !== 2 && argv.length !== 5) return null;
  const first = windowOf(argv[0], argv[1]);
  if (!first) return null;
  if (argv.length === 2) return { windows: [first] };
  if (argv[2] !== '--compare') return null;
  const second = windowOf(argv[3], argv[4]);
  return second ? { windows: [first, second] } : null;
}

/** Each date from `from` to `to`, both included. */
export function daysOf({ from, to }) {
  const days = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += DAY_MS) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
}

/** The whole minutes GitHub bills a job: its time rounded up, 0 when it has none. */
export function billedMinutes(job) {
  const start = Date.parse(job?.started_at ?? '');
  const end = Date.parse(job?.completed_at ?? '');
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return 0;
  return Math.ceil((end - start) / 60000);
}

/**
 * Whether a pull request merged within the window.
 * @param {{ merged_at?: string | null }} pull
 */
export function mergedIn(pull, { from, to }) {
  if (!pull?.merged_at) return false;
  const at = Date.parse(pull.merged_at);
  return at >= Date.parse(`${from}T00:00:00Z`) && at < Date.parse(`${to}T00:00:00Z`) + DAY_MS;
}

const byMinutesThenName = (a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name);

/**
 * The window's minutes per workflow and per job.
 * @param {{ id: number, name: string, status?: string }[]} runs each run once
 * @param {Map<number, object[]> | Record<string, object[]>} jobsByRun each run's jobs, each id once
 * @param {number} merged pull requests merged in the window
 * @returns {{ minutes: number, runs: number, unfinished: number, merged: number,
 *   workflows: { name: string, minutes: number, jobs: { name: string, minutes: number }[] }[] }}
 */
export function summarise(runs, jobsByRun, merged) {
  const jobsOf = (id) => (jobsByRun instanceof Map ? jobsByRun.get(id) : jobsByRun[id]) ?? [];
  const workflows = new Map();
  let minutes = 0;
  for (const run of runs) {
    const workflow = String(run.name ?? '(unnamed workflow)');
    if (!workflows.has(workflow)) workflows.set(workflow, new Map());
    const jobs = workflows.get(workflow);
    for (const job of jobsOf(run.id)) {
      const billed = billedMinutes(job);
      if (billed === 0) continue;
      const name = String(job.name ?? '(unnamed job)');
      jobs.set(name, (jobs.get(name) ?? 0) + billed);
      minutes += billed;
    }
  }
  const list = [...workflows].map(([name, jobs]) => {
    const rows = [...jobs].map(([job, m]) => ({ name: job, minutes: m })).sort(byMinutesThenName);
    return { name, minutes: rows.reduce((sum, r) => sum + r.minutes, 0), jobs: rows };
  }).filter((w) => w.minutes > 0).sort(byMinutesThenName);
  return {
    minutes,
    runs: runs.length,
    unfinished: runs.filter((run) => run.status !== undefined && run.status !== 'completed').length,
    merged,
    workflows: list,
  };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const perPull = (minutes, merged) => (merged > 0 ? (minutes / merged).toFixed(1) : '-');

function headerLines(repo, { from, to }, s) {
  const pulls = s.merged > 0
    ? `${plural(s.merged, 'pull request', 'pull requests')} merged, ${perPull(s.minutes, s.merged)} minutes per merged pull request`
    : 'no pull request merged';
  const lines = [`CI minutes for ${repo}, ${from} to ${to}: ${plural(s.minutes, 'billed minute', 'billed minutes')} over ${plural(s.runs, 'run', 'runs')}, ${pulls}.`];
  if (s.unfinished > 0) {
    lines.push(`${s.unfinished} ${s.unfinished === 1 ? 'run had' : 'runs had'} not finished; only their finished jobs are counted.`);
  }
  return lines;
}

const PUBLIC_LINE = 'This repository is public, so GitHub bills none of this: the figures are what the same runs would bill on a private repository.';

function table(head, rows) {
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells) => cells.map((c, i) => (i === 0 ? c.padEnd(widths[0]) : c.padStart(widths[i])))
    .join('  ').trimEnd();
  return [line(head), ...rows.map(line)];
}

/**
 * The report for one window, or for two side by side, as lines.
 * @param {string} repo owner/name
 * @param {boolean} isPublic whether the repository is public
 * @param {{ window: { from: string, to: string }, summary: ReturnType<typeof summarise> }[]} results
 * @returns {string[]}
 */
export function report(repo, isPublic, results) {
  const lines = results.flatMap(({ window: w, summary }) => headerLines(repo, w, summary));
  if (isPublic) lines.push(PUBLIC_LINE);
  lines.push('');
  if (results.length === 1) {
    const s = results[0].summary;
    const rows = [];
    for (const w of s.workflows) {
      rows.push([w.name, String(w.minutes), perPull(w.minutes, s.merged)]);
      for (const j of w.jobs) rows.push([`  ${j.name}`, String(j.minutes), perPull(j.minutes, s.merged)]);
    }
    rows.push(['Total', String(s.minutes), perPull(s.minutes, s.merged)]);
    return [...lines, ...table(['Workflow / job', 'Minutes', 'Per merged pull request'], rows)];
  }
  const [a, b] = results.map((r) => r.summary);
  const index = (s) => new Map(s.workflows.map((w) => [w.name, {
    minutes: w.minutes, jobs: new Map(w.jobs.map((j) => [j.name, j.minutes])),
  }]));
  const ia = index(a);
  const ib = index(b);
  const change = (ma, mb) => {
    if (a.merged === 0 || b.merged === 0) return '-';
    const d = Number((mb / b.merged - ma / a.merged).toFixed(1));
    if (d === 0) return '0.0';
    return d > 0 ? `+${d.toFixed(1)}` : d.toFixed(1);
  };
  const cells = (label, ma, mb) => [label, String(ma), perPull(ma, a.merged),
    String(mb), perPull(mb, b.merged), change(ma, mb)];
  const order = (names, minutesIn) => [...names]
    .map((name) => ({ name, minutes: minutesIn(name) }))
    .sort(byMinutesThenName)
    .map((x) => x.name);
  const rows = [];
  const workflows = order(new Set([...ia.keys(), ...ib.keys()]), (n) => ib.get(n)?.minutes ?? 0);
  for (const w of workflows) {
    const wa = ia.get(w);
    const wb = ib.get(w);
    rows.push(cells(w, wa?.minutes ?? 0, wb?.minutes ?? 0));
    const jobs = order(new Set([...(wa?.jobs.keys() ?? []), ...(wb?.jobs.keys() ?? [])]),
      (n) => wb?.jobs.get(n) ?? 0);
    for (const j of jobs) rows.push(cells(`  ${j}`, wa?.jobs.get(j) ?? 0, wb?.jobs.get(j) ?? 0));
  }
  rows.push(cells('Total', a.minutes, b.minutes));
  return [...lines, ...table(['Workflow / job', 'Minutes', 'Per merged pull request',
    'Minutes', 'Per merged pull request', 'Change per merged pull request'], rows)];
}

const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });

function ghOnce(root, path, env) {
  return new Promise((done) => {
    execFile('gh', ['api', path], {
      cwd: root, env, encoding: 'utf8', timeout: GH_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024,
    }, (error, stdout, stderr) => {
      if (error?.code === 'ENOENT') { done({ fatal: 'gh is not installed' }); return; }
      if (error) {
        const first = String(stderr || '').split('\n').map((l) => l.trim()).find(Boolean);
        const why = error.killed ? `gh did not answer within ${GH_TIMEOUT_MS / 1000} seconds`
          : `gh failed: ${(first ?? `exit ${error.code}`).replace(/\.$/, '')}`;
        done({ error: why });
        return;
      }
      try {
        done({ value: JSON.parse(stdout) });
      } catch {
        done({ error: 'gh answered with something other than JSON' });
      }
    });
  });
}

/** gh's JSON answer for one API path, tried up to 3 times; throws CouldNotTell. */
async function ask(root, path, { env, retryMs }) {
  let last;
  for (let attempt = 1; attempt <= TRIES; attempt += 1) {
    const r = await ghOnce(root, path, env);
    if (r.fatal) throw new CouldNotTell(r.fatal);
    if (!r.error) return r.value;
    last = r.error;
    if (attempt < TRIES) await pause(retryMs * 2 ** (attempt - 1));
  }
  throw new CouldNotTell(`${path}: ${last}`);
}

async function pages(root, path, key, options, stopAfter = () => false) {
  const all = [];
  for (let page = 1; ; page += 1) {
    const answer = await ask(root, `${path}${path.includes('?') ? '&' : '?'}per_page=${PER_PAGE}&page=${page}`, options);
    const items = answer?.[key];
    if (!Array.isArray(items)) throw new CouldNotTell(`${path}: GitHub answered without a list of ${key}`);
    all.push(...items);
    if (items.length < PER_PAGE || stopAfter(items)) return all;
  }
}

async function eachAtMost(limit, items, work) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      results[i] = await work(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function measure(root, w, branch, options) {
  const runs = new Map();
  for (const day of daysOf(w)) {
    const found = await pages(root, `repos/{owner}/{repo}/actions/runs?created=${day}`, 'workflow_runs', options);
    for (const run of found) if (!runs.has(run.id)) runs.set(run.id, run);
  }
  const list = [...runs.values()];
  const jobsByRun = new Map();
  await eachAtMost(JOB_CALLS_AT_ONCE, list, async (run) => {
    const jobs = await pages(root, `repos/{owner}/{repo}/actions/runs/${run.id}/jobs?filter=all`, 'jobs', options);
    const once = new Map();
    for (const job of jobs) {
      const key = [job.name, job.started_at, job.completed_at, job.runner_name].join('\u0000');
      if (!once.has(key)) once.set(key, job);
    }
    jobsByRun.set(run.id, [...once.values()]);
  });
  const since = Date.parse(`${w.from}T00:00:00Z`);
  const pullsPath = `repos/{owner}/{repo}/pulls?state=closed&base=${encodeURIComponent(branch)}&sort=updated&direction=desc`;
  const pulls = [];
  for (let page = 1; ; page += 1) {
    const answer = await ask(root, `${pullsPath}&per_page=${PER_PAGE}&page=${page}`, options);
    if (!Array.isArray(answer)) throw new CouldNotTell(`${pullsPath}: GitHub answered without a list of pull requests`);
    pulls.push(...answer);
    const lastUpdated = Date.parse(answer.at(-1)?.updated_at ?? '');
    if (answer.length < PER_PAGE || lastUpdated < since) break;
  }
  const merged = new Set(pulls.filter((p) => mergedIn(p, w)).map((p) => p.number ?? p.id)).size;
  return summarise(list, jobsByRun, merged);
}

/**
 * The report's lines and exit for a command line already understood.
 * @returns {Promise<{ lines: string[], exit: number }>}
 */
export async function ciMinutes(root, windows, { env = process.env } = {}) {
  const couldNotTell = (reason) => ({ lines: [`CI minutes: could not tell — ${reason}.`], exit: 1 });
  const origin = originOnGitHub(root, env);
  if (origin.error) return couldNotTell(origin.error);
  const raw = Number(env.CI_MINUTES_RETRY_MS);
  const options = { env, retryMs: env.CI_MINUTES_RETRY_MS !== undefined && raw >= 0 ? raw : 2000 };
  try {
    const repo = await ask(root, 'repos/{owner}/{repo}', options);
    const branch = repo?.default_branch;
    if (typeof branch !== 'string' || branch === '') throw new CouldNotTell('GitHub named no default branch');
    const results = [];
    for (const w of windows) results.push({ window: w, summary: await measure(root, w, branch, options) });
    return { lines: report(repo.full_name ?? '{owner}/{repo}', repo.private === false, results), exit: 0 };
  } catch (e) {
    if (e instanceof CouldNotTell) return couldNotTell(e.message.replace(/\.$/, ''));
    throw e;
  }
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
    const result = await ciMinutes(root, opts.windows);
    process.stdout.write(`${result.lines.join('\n')}\n`);
    process.exitCode = result.exit;
  }
}
