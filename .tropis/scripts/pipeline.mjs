// Shared machinery: no part of this file is project-owned.
/**
 * The host-neutral pipeline a set-up project runs. Stages stay in one order.
 * The deploy gate runs on a push only when every earlier stage passed or was
 * empty. A pull request deploys to the branch's environment when the branch
 * slot is filled and the change is not prose and framework alone; where the
 * slot is filled and the end-to-end stage runs, it deploys before that stage
 * and the gate does not deploy again. A pull request of prose and framework
 * files alone, counting every commit on it, gets no environment: the plan says
 * `prose=yes` and `create=skipped`, and one that later gains other changes is
 * created on the first push that carries them. `branch sweep` removes the
 * environments of closed pull requests whose close started no run, where the
 * project lists its environments in pipeline/branch/list.sh. `branch ready`
 * deploys a pull request's environment only when it is missing or not on the
 * checked-out commit, for a run of one end-to-end test started by hand. `plan`
 * decides which stages run from the diff, and the block at the bottom runs
 * only when this file is the program.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * In order: framework checks, sanity checks, unit and seam tests, integration
 * tests, end-to-end tests, deploy.
 */
export const STAGES = Object.freeze([
  'framework',
  'sanity',
  'unit',
  'integration',
  'end-to-end',
  'deploy',
]);

const BEFORE_DEPLOY = STAGES.slice(0, -1);

/**
 * The name of a branch's environment. Lowercase, each run of characters
 * outside `[a-z0-9]` becomes one `-`, and `-` is trimmed from both ends.
 * A name that does not start with a letter is prefixed with `b-`. A name
 * longer than 24 characters keeps its first 17, drops a trailing `-`, and
 * appends `-` plus the first 6 hex characters of the SHA-1 of the original
 * branch name. A branch of only symbols has no name.
 * @param {string} branch
 * @returns {string}
 */
export function environmentName(branch) {
  let name = branch.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (name === '') throw new Error('environment: a branch of only symbols has no name');
  if (!/^[a-z]/.test(name)) name = `b-${name}`;
  if (name.length > 24) {
    const prefix = name.slice(0, 17).replace(/-+$/, '');
    const hash = createHash('sha1').update(branch).digest('hex').slice(0, 6);
    name = `${prefix}-${hash}`;
  }
  return name;
}

/**
 * What `branch sweep` does with each environment `list.sh` printed, in the order
 * printed. A pull request names an environment when `environmentName` of its head
 * ref is that name; a head ref with no name names nothing. For each name the first
 * that applies decides: a permanent name is kept; one an open pull request names is
 * kept, giving the lowest such number; one no closed pull request names is kept, so
 * a developer's own environment, or one made outside the branch slot, stays; one
 * whose most recently closed pull request closed less than `graceMinutes` before
 * `now` is kept, because that pull request's own run removes it; any other is
 * removed, with that pull request's number and head ref.
 * @param {{ listed: string[], permanent: string[], open: object[], closed: object[], now: Date, graceMinutes?: number }} input
 *   `listed` normalised as `branch sweep` does; `open` and `closed` as GitHub's REST
 *   API lists pull requests, of which only `number`, `head.ref` and `closed_at` are read.
 * @returns {{ name: string, action: 'keep' | 'remove', reason: string, number?: number, branch?: string }[]}
 */
export function sweepDecisions({ listed, permanent, open, closed, now, graceMinutes = 60 }) {
  const named = (pull) => {
    const ref = pull?.head?.ref;
    if (typeof ref !== 'string') return null;
    try {
      return environmentName(ref);
    } catch {
      return null;
    }
  };
  const openNames = open.map((pull) => ({ pull, name: named(pull) }));
  const closedNames = closed.map((pull) => ({ pull, name: named(pull), at: Date.parse(pull?.closed_at) }));
  const graceMs = graceMinutes * 60 * 1000;
  return listed.map((name) => {
    if (permanent.includes(name)) return { name, action: 'keep', reason: 'permanent' };
    const opened = openNames.filter((entry) => entry.name === name).map((entry) => entry.pull.number);
    if (opened.length > 0) {
      return { name, action: 'keep', reason: `pull request #${Math.min(...opened)} is open` };
    }
    const closings = closedNames.filter((entry) => entry.name === name);
    if (closings.length === 0) return { name, action: 'keep', reason: 'no closed pull request names it' };
    const latest = closings.reduce((best, entry) => ((entry.at > best.at || Number.isNaN(best.at)) ? entry : best));
    const { number } = latest.pull;
    if (now.getTime() - latest.at < graceMs) {
      return {
        name,
        action: 'keep',
        reason: `pull request #${number} closed less than ${graceMinutes} minutes ago; its own run removes it`,
      };
    }
    return { name, action: 'remove', reason: `pull request #${number} is closed`, number, branch: latest.pull.head.ref };
  });
}

/**
 * Paths that count as framework. The directory entries are the `for p in`
 * loop in set-up-project.sh that writes export-ignore. The last two are not
 * in that loop: a project's model picks, and its own framework-stage script.
 */
export const FRAMEWORK_PATHS = Object.freeze([
  '.claude/',
  '.cursor/',
  '.tropis/',
  'CLAUDE.md',
  'AGENTS.md',
  'feature-catalog.yaml',
  'docs/superpowers/',
  'docs/backlog-board/',
  'docs/verification-log.md',
  'docs/project-brief.md',
  'docs/readme/',
  'docs/BLUEPRINT-UPSTREAM.md',
  'docs/model-picks.md',
  'pipeline/framework.sh',
]);

const FULL_RUN = {
  missingBase: 'plan: no base was given, so this is a full run',
  zeroBase: 'plan: the base is all zeros, so this is a full run',
  unresolvedBase: 'plan: the base does not resolve, so this is a full run',
  emptyDiff: 'plan: the diff lists no paths, so this is a full run',
};

function git(root, args) {
  return spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
}

/** `*` stays inside one path segment. `**` crosses segments, including none. */
function globToRegExp(pattern) {
  let source = '';
  let i = 0;
  while (i < pattern.length) {
    if (pattern.startsWith('**/', i)) {
      source += '(?:.*/)?';
      i += 3;
      continue;
    }
    if (pattern.startsWith('**', i)) {
      source += '.*';
      i += 2;
      continue;
    }
    if (pattern[i] === '*') {
      source += '[^/]*';
      i += 1;
      continue;
    }
    const ch = pattern[i];
    source += '\\^$+?()[]{}|.'.includes(ch) ? `\\${ch}` : ch;
    i += 1;
  }
  return new RegExp(`^${source}$`);
}

function patternMatches(pattern, path) {
  if (pattern.endsWith('/')) {
    const dir = pattern.slice(0, -1);
    return path === dir || path.startsWith(`${dir}/`);
  }
  return globToRegExp(pattern).test(path);
}

function matchesFramework(path) {
  return FRAMEWORK_PATHS.some((pattern) => patternMatches(pattern, path));
}

/**
 * Whether `path` is prose under `proseText`. Blank lines and `#` lines are
 * ignored. A line ending in `/` is that directory and everything under it.
 * A line starting with `!` re-includes the path. The last matching line wins.
 * A missing file (`null`) means nothing is prose.
 * @param {string} path
 * @param {string | null} proseText
 * @returns {boolean}
 */
export function matchesProse(path, proseText) {
  if (proseText == null) return false;
  let prose = false;
  for (const raw of proseText.split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const negated = line.startsWith('!');
    const pattern = (negated ? line.slice(1) : line).trim();
    if (pattern === '' || !patternMatches(pattern, path)) continue;
    prose = !negated;
  }
  return prose;
}

/**
 * True when there is at least one path and every path is framework or prose.
 * An empty diff is not this: it is a full run.
 * @param {string[]} paths
 * @param {string | null} proseText
 * @returns {boolean}
 */
export function isProseAndFramework(paths, proseText) {
  return paths.length > 0
    && paths.every((path) => matchesFramework(path) || matchesProse(path, proseText));
}

/**
 * Whether a pull request touches prose and framework files alone. The files
 * are those of the net diff `base...head` and of every commit in
 * `base..head`, so a pull request that added code and took it out again is
 * not prose: it had an environment. A merge commit lists no files of its own,
 * which is wanted. `null` when either revision does not resolve or git fails.
 * @param {string} root
 * @param {{ base: string, head: string }} revisions
 * @returns {boolean | null}
 */
export function pullRequestProse(root, { base, head }) {
  for (const revision of [base, head]) {
    if (!revision || /^0+$/.test(revision)) return null;
    const resolved = git(root, ['rev-parse', '--verify', '--quiet', `${revision}^{commit}`]);
    if (resolved.status !== 0) return null;
  }
  const net = git(root, ['diff', '--name-only', '--no-renames', `${base}...${head}`]);
  const each = git(root, ['log', '--format=', '--name-only', '--no-renames', `${base}..${head}`]);
  if (net.status !== 0 || each.status !== 0) return null;
  const paths = [...new Set(`${net.stdout}\n${each.stdout}`.split('\n').filter((line) => line !== ''))];
  return isProseAndFramework(paths, readProse(root));
}

/**
 * Whether a pull request event creates the branch's environment. `prose` and
 * `proseBefore` are `pullRequestProse` answers for the head now and for the
 * head before a push; `null` is unknown. A prose pull request creates none; a
 * push creates it only when the pull request was prose (or cannot be told, as
 * after a force push) before it, since otherwise the environment exists. A push
 * also creates it when `cancelledCreate` says an earlier run's creation may have
 * been cancelled (FW-094). Marking a draft ready decides as a push does, with the
 * commit a green run of the pull request passed at as the head before: a draft's
 * pushes start no run, so no environment was created unless that run had code
 * (FW-103).
 * @param {{ branch: string, action: string, prose: boolean | null, proseBefore?: boolean | null, cancelledCreate?: boolean }} input
 * @returns {'run' | 'skipped'}
 */
export function createDecision({ branch, action, prose, proseBefore = null, cancelledCreate = false }) {
  if (branch !== 'filled' || prose === true) return 'skipped';
  if (action === 'opened' || action === 'reopened') return 'run';
  if (action === 'synchronize') return proseBefore !== false || cancelledCreate ? 'run' : 'skipped';
  if (action === 'ready_for_review') return proseBefore !== false ? 'run' : 'skipped';
  return 'skipped';
}

function classify(root, proseOnly) {
  const stages = {};
  for (const stage of STAGES) {
    if (stage === 'framework') stages[stage] = 'run';
    else if (proseOnly) stages[stage] = 'skipped';
    else if (existsSync(join(root, 'pipeline', `${stage}.sh`))) stages[stage] = 'run';
    else stages[stage] = 'empty';
  }
  return stages;
}

function readProse(root) {
  const prosePath = join(root, 'pipeline', 'prose.txt');
  return existsSync(prosePath) ? readFileSync(prosePath, 'utf8') : null;
}

const CODE_STAGES = STAGES.filter((stage) => stage !== 'framework' && stage !== 'deploy');

/**
 * Narrows a plan when the tree about to be tested differs from `passed` only
 * in prose and framework files. The diff is two-dot (tree against tree), not
 * from the merge base, so a change the passed commit had and `head` dropped
 * still counts. It only ever turns stages into skips; `deploy` keeps its value.
 * On a push whose tree is exactly the passed one (an empty diff), `framework`
 * is skipped besides the code stages, whatever the plan ran: the framework
 * checks read prose, so any difference runs them, and on a pull request they
 * always run, because what they check depends on `origin/main`. Otherwise the
 * code stages are skipped only when the plan would run one. Returns the plan
 * unchanged, with a note on why, when the code differs or `passed` does not
 * resolve, and with no note when no code stage runs and the framework checks
 * stay.
 */
function applyPassed(root, outcome, { passed, head, event }) {
  const runsCode = CODE_STAGES.some((stage) => outcome.stages[stage] === 'run');
  if (!runsCode && event !== 'push') return outcome;
  const short = passed.slice(0, 7);
  const resolved = git(root, ['rev-parse', '--verify', '--quiet', `${passed}^{commit}`]);
  if (resolved.status !== 0) {
    if (!runsCode) return outcome;
    return { ...outcome, note: `plan: ${passed} does not resolve, so this is planned from the whole diff` };
  }
  const diff = git(root, ['diff', '--name-only', '--no-renames', passed, head]);
  if (diff.status !== 0) return { error: (diff.stderr || 'plan: git diff failed').trim() };
  const paths = diff.stdout.split('\n').filter((line) => line !== '');
  if (paths.length === 0 && event === 'push') {
    const stages = { ...outcome.stages, framework: 'skipped' };
    for (const stage of CODE_STAGES) stages[stage] = 'skipped';
    return {
      ...outcome,
      stages,
      passed: resolved.stdout.trim(),
      note: `plan: the files passed at ${short}, so the framework checks and the stages are skipped`,
    };
  }
  if (!runsCode) return outcome;
  if (paths.length > 0 && !isProseAndFramework(paths, readProse(root))) {
    return { ...outcome, note: `plan: code changed since ${short} passed, so this is planned from the whole diff` };
  }
  const stages = { ...outcome.stages };
  for (const stage of CODE_STAGES) stages[stage] = 'skipped';
  return {
    ...outcome,
    stages,
    passed: resolved.stdout.trim(),
    note: `plan: the code passed at ${short}, so the stages are skipped`,
  };
}

function planFromDiff(root, { base, head }) {
  if (base === undefined) return { stages: classify(root, false), reason: FULL_RUN.missingBase };
  if (/^0+$/.test(base)) return { stages: classify(root, false), reason: FULL_RUN.zeroBase };
  const resolved = git(root, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`]);
  if (resolved.status !== 0) {
    return { stages: classify(root, false), reason: FULL_RUN.unresolvedBase };
  }
  const diff = git(root, ['diff', '--name-only', '--no-renames', `${base}...${head}`]);
  if (diff.status !== 0) return { error: (diff.stderr || 'plan: git diff failed').trim() };
  const paths = diff.stdout.split('\n').filter((line) => line !== '');
  if (paths.length === 0) return { stages: classify(root, false), reason: FULL_RUN.emptyDiff };
  return { stages: classify(root, isProseAndFramework(paths, readProse(root))), reason: null };
}

/**
 * Six stage values for the diff `base...head` in `root`. `reason` is the one
 * stderr line when the result is a full run because the base is missing, all
 * zeros, unresolved, or the diff is empty. With `passed` (a commit whose code
 * already passed) the code stages are skipped when only prose and framework
 * files differ from it; with `event` `push` and a tree identical to it, the
 * framework checks are skipped too. `passed` in the result is then its full
 * hash, and `note` says what was decided either way.
 * @param {string} root
 * @param {{ base?: string, head?: string, passed?: string, event?: string }} [options]
 * @returns {{ stages?: Record<string, string>, reason?: string | null, passed?: string, note?: string, error?: string }}
 */
export function planStages(root, { base, head = 'HEAD', passed, event } = {}) {
  const outcome = planFromDiff(root, { base, head });
  if (outcome.error || passed === undefined) return outcome;
  return applyPassed(root, outcome, { passed, head, event });
}

/**
 * Where the end-to-end stage runs: `environment` when a pull request has a
 * filled branch slot and the stage is planned to run, so it tests the commit
 * deployed to the branch's environment; otherwise `runner`, beside the other
 * stages.
 * @param {{ stages: Record<string, string>, branch: string, event: string }} input
 * @returns {'environment' | 'runner'}
 */
export function endToEndOn({ stages, branch, event }) {
  if (event === 'pull_request' && branch === 'filled' && stages['end-to-end'] === 'run') return 'environment';
  return 'runner';
}

/**
 * The results the gate decides on. On a pull request whose plan says
 * `end-to-end-on=environment`, the `end-to-end-deployed` job's result stands in for the
 * end-to-end stage's; otherwise the results are returned unchanged.
 * @param {Record<string, string>} plan
 * @param {Record<string, string>} results
 * @param {string} event
 * @returns {Record<string, string>}
 */
function stageResults(plan, results, event) {
  if (event !== 'pull_request' || plan['end-to-end-on'] !== 'environment') return results;
  return { ...results, 'end-to-end': results['end-to-end-deployed'] };
}

/**
 * Stages that block a deploy: a failure or a cancellation, or a stage that was
 * planned to run and finished as anything other than success. A stage GitHub
 * skipped because an earlier one failed is in that second group.
 * @param {Record<string, string>} plan
 * @param {Record<string, string>} results
 * @returns {string[]}
 */
function stagesThatDidNotPass(plan, results) {
  return BEFORE_DEPLOY.filter((stage) => {
    const result = results[stage];
    if (result === 'failure' || result === 'cancelled') return true;
    return plan[stage] === 'run' && result !== 'success';
  });
}

/**
 * `run`, `held`, `empty` or `skipped`. Held wins over everything. On a pull
 * request, a plan carrying `passed` (the same code already passed, and the
 * branch's environment holds it) skips, as does prose and framework alone; a filled branch slot
 * runs; otherwise the pull request skips. `branch` defaults to `empty`, so
 * a caller that does not know about the slot decides as before. A push
 * ignores the slot and uses the deploy's own planned value. Where the plan
 * says `end-to-end-on=environment` on a pull request, `results['end-to-end-deployed']` is the
 * end-to-end stage's result, and a pull request that is not held skips: that
 * job already deployed the commit.
 * @param {{
 *   plan: Record<string, string>,
 *   results: Record<string, string>,
 *   event: string,
 *   branch?: 'filled' | 'empty',
 * }} input
 * @returns {'run' | 'held' | 'empty' | 'skipped'}
 */
export function gateDecision({ plan, results: rawResults, event, branch = 'empty' }) {
  const results = stageResults(plan, rawResults, event);
  if (stagesThatDidNotPass(plan, results).length > 0) return 'held';
  if (event === 'pull_request') {
    if (plan['end-to-end-on'] === 'environment') return 'skipped';
    if (plan.passed) return 'skipped';
    if (plan.deploy === 'skipped') return 'skipped';
    if (branch === 'filled') return 'run';
    return 'skipped';
  }
  return plan.deploy;
}

function plannedCell(stage, plan, results) {
  const planned = plan[stage];
  if (planned === 'skipped' && plan.passed && stage === 'framework') {
    return `skipped — the same files passed at \`${plan.passed.slice(0, 7)}\``;
  }
  if (planned === 'skipped' && plan.passed) {
    return `skipped — the same code passed at \`${plan.passed.slice(0, 7)}\``;
  }
  if (planned === 'skipped') return 'skipped — only prose and framework files changed';
  if (planned === 'empty') return `empty — no pipeline/${stage}.sh`;
  const result = results[stage];
  if (result === 'success') return 'run — passed';
  if (result === 'failure') return 'run — failed';
  if (result === 'cancelled') return 'run — cancelled';
  return 'not run — an earlier stage failed';
}

function deployCell(plan, rawResults, event, branch = 'empty') {
  const results = stageResults(plan, rawResults, event);
  const decision = gateDecision({ plan, results: rawResults, event, branch });
  if (decision === 'held') {
    return `held — ${stagesThatDidNotPass(plan, results).join(', ')} did not pass`;
  }
  if (event === 'pull_request') {
    if (plan['end-to-end-on'] === 'environment') {
      return "skipped — the end-to-end stage deployed this commit to the branch's environment";
    }
    if (plan.passed) {
      return `skipped — the same code passed at \`${plan.passed.slice(0, 7)}\`, and the environment has it`;
    }
    if (plan.deploy === 'skipped') return 'skipped — only prose and framework files changed';
    if (branch === 'filled') return "will run — to the branch's environment";
    return 'skipped — no pipeline/branch/';
  }
  if (plan.deploy === 'empty') return 'empty';
  if (plan.deploy === 'skipped') return 'skipped — only prose and framework files changed';
  return 'will run';
}

/**
 * One Markdown row per stage, deploy included. The second column starts with
 * the phrase for what happened to that stage.
 * @param {{
 *   plan: Record<string, string>,
 *   results: Record<string, string>,
 *   event: string,
 *   branch?: 'filled' | 'empty',
 * }} input
 * @returns {string}
 */
export function summaryTable({ plan, results: rawResults, event, branch = 'empty' }) {
  const results = stageResults(plan, rawResults, event);
  const rows = STAGES.map((stage) => {
    const cell = stage === 'deploy'
      ? deployCell(plan, rawResults, event, branch)
      : plannedCell(stage, plan, results);
    return `| ${stage} | ${cell} |`;
  });
  return ['| Stage | Result |', '| --- | --- |', ...rows, ''].join('\n');
}

function parsePlanArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--cancelled-create') {
      opts['cancelled-create'] = true;
      continue;
    }
    if (!['--base', '--head', '--passed', '--event', '--action', '--before'].includes(arg)) {
      return { error: `plan: unknown argument ${arg}` };
    }
    const value = argv[i + 1];
    if ((arg === '--action' || arg === '--before') && (value === undefined || value === '')) {
      return { error: `plan: ${arg} needs a value` };
    }
    if (arg === '--event' && (value === undefined || value === '')) {
      return { error: 'plan: --event needs push or pull_request' };
    }
    if (value === undefined) return { error: `plan: ${arg} needs a revision` };
    opts[arg.slice(2)] = value;
    i += 1;
  }
  if (opts.action !== undefined && opts.event !== 'pull_request') {
    return { error: 'plan: --action needs --event pull_request' };
  }
  if (opts.before !== undefined && opts.action !== 'synchronize') {
    return { error: 'plan: --before is for --action synchronize' };
  }
  if (opts['cancelled-create'] && opts.action !== 'synchronize') {
    return { error: 'plan: --cancelled-create is for --action synchronize' };
  }
  return { opts };
}

/**
 * Branch names on `origin`, or null when this repository has no origin.
 * False when origin is configured and listing it fails.
 * @param {string} root
 * @returns {string[] | null | false}
 */
function originBranches(root) {
  const remote = git(root, ['remote', 'get-url', 'origin']);
  if (remote.status !== 0) return null;
  const listed = git(root, ['ls-remote', '--heads', 'origin']);
  if (listed.status !== 0) {
    process.stderr.write(`environment: could not list branches on origin\n${listed.stderr ?? ''}`);
    return false;
  }
  const names = [];
  for (const line of listed.stdout.split('\n')) {
    if (line === '') continue;
    const ref = line.slice(line.indexOf('\t') + 1);
    if (ref.startsWith('refs/heads/')) names.push(ref.slice('refs/heads/'.length));
  }
  return names;
}

/**
 * The label `branch create --if-open` puts on a pull request before it creates the
 * environment. The closing event's payload carries it, so the workflow starts the
 * job that removes an environment only for a pull request that has one.
 */
export const ENVIRONMENT_LABEL = 'tropis-environment';

const BRANCH_ACTIONS = ['create', 'deploy', 'remove'];
const STAGING_SCRIPTS = ['reset.sh', 'deploy.sh'];

/** Every file under dir, as paths relative to it, in sorted order. */
function filesUnder(dir, prefix = '') {
  const found = [];
  for (const entry of readdirSync(join(dir, prefix), { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...filesUnder(dir, rel));
    else if (entry.isFile()) found.push(rel);
  }
  return found.sort();
}

/**
 * `filled` when `pipeline/staging/` has reset and deploy. `empty` when it has
 * neither. One without the other is an error naming the missing script, the
 * same shape as `branchSlot`. A project still on the layout this replaced is
 * refused rather than read as empty: the old folder, or a script reading the
 * old variable, would otherwise deploy nothing and say nothing.
 * @param {string} root
 * @returns {{ slot?: 'filled' | 'empty', error?: string }}
 */
export function stagingSlot(root) {
  if (existsSync(join(root, 'pipeline', 'candidate'))) {
    return {
      error: 'staging: pipeline/candidate/ is the old name of pipeline/staging/ — run git mv pipeline/candidate pipeline/staging',
    };
  }
  const dir = join(root, 'pipeline', 'staging');
  if (existsSync(dir)) {
    const stale = filesUnder(dir)
      .find((rel) => readFileSync(join(dir, rel), 'utf8').includes('TROPIS_CANDIDATE'));
    if (stale) {
      return { error: `staging: pipeline/staging/${stale} reads TROPIS_CANDIDATE, now TROPIS_STAGING_COMMIT` };
    }
  }
  const missing = STAGING_SCRIPTS.filter((name) => !existsSync(join(dir, name)));
  if (missing.length === STAGING_SCRIPTS.length) return { slot: 'empty' };
  if (missing.length === 0) return { slot: 'filled' };
  return { error: `staging: pipeline/staging/ is missing ${missing.join(', ')}` };
}

/**
 * The summary every deploy to staging writes. `byHand` null means the deploy
 * did not finish, so lines it may have written are left out.
 * @param {{ hash: string, reset: string, deploy: string, byHand: string[] | null }} outcome
 * @returns {string}
 */
export function stagingSummary({ hash, reset, deploy, byHand }) {
  const lines = [
    '### Deploy to staging',
    '',
    `- Commit: \`${hash}\``,
    `- Reset: ${reset}`,
    `- Deploy: ${deploy}`,
  ];
  if (byHand == null) lines.push('- By hand: not known — the deploy did not finish');
  else if (byHand.length === 0) lines.push('- By hand: nothing, as deploy.sh reported');
  else {
    lines.push('- By hand:');
    for (const line of byHand) lines.push(`  - ${line}`);
  }
  lines.push('');
  return lines.join('\n');
}

/**
 * The summary goes to stdout always, where /release reads it from the run's log,
 * and to the summary file too when one is given.
 */
function writeStagingSummary(summary, text) {
  if (summary) appendFileSync(summary, text);
  process.stdout.write(text);
}

function headHash(root) {
  const result = git(root, ['rev-parse', 'HEAD']);
  if (result.status !== 0) return null;
  return result.stdout.trim();
}

const RELEASE_TAG = /^v\d+\.\d+\.\d+$/;

/**
 * Production's version: the highest tag of the form vX.Y.Z by version order. Any other
 * tag, such as v1.1.0-rc.1, is not a release. `''` when there is none, null when git fails.
 */
function highestReleaseTag(root) {
  const listed = git(root, ['tag', '--list', 'v*', '--sort=-v:refname']);
  if (listed.status !== 0) return null;
  return listed.stdout.split('\n').find((line) => RELEASE_TAG.test(line)) ?? '';
}

function byHandLines(text) {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/**
 * Writes the tag's files into dir. The archive goes through a file, never a spawn
 * buffer: spawnSync's default maxBuffer is 1 MiB, and a real project's tag archives
 * to more than that, which fails with ENOBUFS and no exit status.
 */
function extractTag(root, tag, dir) {
  const tarPath = join(dir, '.tropis-production.tar');
  const archive = spawnSync('git', ['-C', root, 'archive', '-o', tarPath, tag]);
  if ((archive.status ?? 1) !== 0) return false;
  const extracted = spawnSync('tar', ['-xf', tarPath, '-C', dir]);
  rmSync(tarPath, { force: true });
  return (extracted.status ?? 1) === 0;
}

/** Runs reset.sh against the tag's files. The directory is removed either way. */
function stagingReset(root, env, tag) {
  const dir = mkdtempSync(join(tmpdir(), 'tropis-staging-'));
  try {
    if (!extractTag(root, tag, dir)) {
      process.stderr.write('staging: could not read the production tag\n');
      return { status: 1, failed: 'extract' };
    }
    const status = runScript(root, join(root, 'pipeline', 'staging', 'reset.sh'), {
      ...env,
      TROPIS_PRODUCTION_TAG: tag,
      TROPIS_PRODUCTION_DIR: dir,
    });
    return { status };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Runs deploy.sh. By-hand lines count only when it exits 0. */
function stagingDeployScript(root, env) {
  const dir = mkdtempSync(join(tmpdir(), 'tropis-by-hand-'));
  const byHandPath = join(dir, 'by-hand.txt');
  writeFileSync(byHandPath, '');
  try {
    const status = runScript(root, join(root, 'pipeline', 'staging', 'deploy.sh'), {
      ...env,
      TROPIS_BY_HAND: byHandPath,
    });
    const byHand = status === 0 ? byHandLines(readFileSync(byHandPath, 'utf8')) : null;
    return { status, byHand };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function deployToStaging(root, summary) {
  const hash = headHash(root);
  if (!hash) {
    process.stderr.write('staging: the checkout has no commit\n');
    return 1;
  }
  const slot = stagingSlot(root);
  if (slot.error) {
    process.stderr.write(`${slot.error}\n`);
    return 1;
  }
  if (slot.slot === 'empty') {
    process.stdout.write('staging: empty — no pipeline/staging/, so nothing was deployed to staging\n');
    writeStagingSummary(summary, stagingSummary({
      hash,
      reset: 'not run — no pipeline/staging/',
      deploy: 'not run — no pipeline/staging/',
      byHand: null,
    }));
    return 0;
  }
  const env = stageEnv();
  if (!env) return 1;
  env.TROPIS_STAGING_COMMIT = hash;
  const tag = highestReleaseTag(root);
  if (tag === null) {
    process.stderr.write('staging: could not list tags\n');
    return 1;
  }
  let reset = 'not needed — no release yet';
  if (tag !== '') {
    const resetRun = stagingReset(root, env, tag);
    if (resetRun.failed) return resetRun.status;
    if (resetRun.status !== 0) {
      writeStagingSummary(summary, stagingSummary({
        hash,
        reset: `failed — reset.sh exited ${resetRun.status}`,
        deploy: 'not run — reset.sh failed',
        byHand: null,
      }));
      return resetRun.status;
    }
    reset = `to \`${tag}\``;
  }
  const deployRun = stagingDeployScript(root, env);
  writeStagingSummary(summary, stagingSummary({
    hash,
    reset,
    deploy: deployRun.status === 0 ? 'deployed' : `failed — deploy.sh exited ${deployRun.status}`,
    byHand: deployRun.byHand,
  }));
  return deployRun.status;
}

function parseStagingDeployArgs(argv) {
  let summary;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] !== '--summary') return null;
    summary = argv[i + 1];
    if (summary === undefined) return null;
    i += 1;
  }
  return { summary };
}

function stagingUsage() {
  process.stderr.write('staging: use slot or deploy\n');
  return 2;
}

/** `slot` reports the slot. `deploy` resets, deploys, and writes the summary. */
function stagingCommand(root, sub, rest) {
  if (sub === 'slot') {
    if (rest.length !== 0) return stagingUsage();
    const slot = stagingSlot(root);
    if (slot.error) {
      process.stderr.write(`${slot.error}\n`);
      return 1;
    }
    process.stdout.write(`staging=${slot.slot}\n`);
    return 0;
  }
  if (sub === 'deploy') {
    const parsed = parseStagingDeployArgs(rest);
    if (!parsed) return stagingUsage();
    return deployToStaging(root, parsed.summary);
  }
  return stagingUsage();
}

/**
 * `filled` when `pipeline/branch/` has create, deploy and remove. `empty`
 * when it has none of them. Anything between is an error naming what is
 * missing, so a run fails at plan rather than at a later script.
 * @param {string} root
 * @returns {{ slot?: 'filled' | 'empty', error?: string }}
 */
function branchSlot(root) {
  const missing = BRANCH_ACTIONS
    .map((action) => `${action}.sh`)
    .filter((name) => !existsSync(join(root, 'pipeline', 'branch', name)));
  if (missing.length === BRANCH_ACTIONS.length) return { slot: 'empty' };
  if (missing.length === 0) return { slot: 'filled' };
  return { error: `plan: pipeline/branch/ is missing ${missing.join(', ')}` };
}

/**
 * The environment name, or a status when the branch cannot be named.
 * Create and deploy refuse when another remote branch would get the same
 * name, and the message names both branches. With no origin there is
 * nothing to compare. `message` is omitted when listing origin already
 * wrote the reason.
 * @param {string} root
 * @param {string | undefined} branch
 * @param {{ checkCollision?: boolean }} [options]
 * @returns {{ name?: string, status?: number, message?: string }}
 */
function resolveEnvironment(root, branch, { checkCollision = true } = {}) {
  if (!branch) return { status: 2, message: 'environment: needs a branch\n' };
  let name;
  try {
    name = environmentName(branch);
  } catch (error) {
    return { status: 1, message: `${error.message}\n` };
  }
  if (!checkCollision) return { name };
  const heads = originBranches(root);
  if (heads === false) return { status: 1 };
  if (heads) {
    const collisions = [];
    for (const other of heads) {
      if (other === branch) continue;
      try {
        if (environmentName(other) === name) collisions.push(other);
      } catch {
        // A remote branch of only symbols has no name, so it cannot collide.
      }
    }
    if (collisions.length > 0) {
      const listed = [branch, ...collisions].join(' and ');
      return { status: 1, message: `environment: ${listed} both name ${name}\n` };
    }
  }
  return { name };
}

/**
 * Prints the environment name. `--no-check` skips listing origin, so closing
 * a pull request can still name an environment another branch now shares.
 * Any other argument after the branch exits 2. Exit status is otherwise the
 * resolver's.
 * @param {string} root
 * @param {string[]} args
 * @returns {number}
 */
function environmentCommand(root, args) {
  const [branch, ...rest] = args;
  if (rest.length > 1 || (rest.length === 1 && rest[0] !== '--no-check')) {
    const unknown = rest.find((arg) => arg !== '--no-check') ?? rest[1];
    process.stderr.write(`environment: unknown argument ${unknown}\n`);
    return 2;
  }
  const resolved = resolveEnvironment(root, branch, { checkCollision: rest.length === 0 });
  if (resolved.message) process.stderr.write(resolved.message);
  if (resolved.status) return resolved.status;
  process.stdout.write(`${resolved.name}\n`);
  return 0;
}

/**
 * Six skipped stage lines and the slot. With `revisions` (the pull request's
 * base and head) it also says whether the pull request was prose alone, which
 * decides whether its environment is removed; a head that does not resolve is
 * `prose=no`. A partial slot is the same error `plan` already gives.
 * @param {string} root
 * @param {{ base: string, head: string }} [revisions]
 * @returns {number}
 */
function closedPlan(root, revisions) {
  const slot = branchSlot(root);
  if (slot.error) {
    process.stderr.write(`${slot.error}\n`);
    return 1;
  }
  const stages = {};
  for (const stage of STAGES) stages[stage] = 'skipped';
  const outcome = { stages, branch: slot.slot };
  if (revisions) outcome.prose = pullRequestProse(root, revisions) === true;
  writePlan(outcome);
  return 0;
}

const PERMANENT_DEFAULT = Object.freeze(['production', 'staging', 'development']);

/**
 * The permanent environment names. When pipeline/branch/permanent.txt exists its
 * names, lowercased, without blank or `#` lines, replace the default list, so a
 * file with no names makes nothing permanent.
 * @param {string} root
 * @returns {{ names: readonly string[], listed: boolean }}
 */
function permanentNames(root) {
  const listPath = join(root, 'pipeline', 'branch', 'permanent.txt');
  if (!existsSync(listPath)) return { names: PERMANENT_DEFAULT, listed: false };
  const names = readFileSync(listPath, 'utf8')
    .split('\n')
    .map((line) => line.trim().toLowerCase())
    .filter((line) => line !== '' && !line.startsWith('#'));
  return { names, listed: true };
}

/**
 * The refusal for a branch whose environment is permanent, or null. A missing
 * or nameless branch is left to resolveEnvironment, which reports it.
 * @param {string} root
 * @param {string | undefined} branch
 * @returns {string | null}
 */
function permanentRefusal(root, branch) {
  if (!branch) return null;
  let name;
  try {
    name = environmentName(branch);
  } catch {
    return null;
  }
  const { names, listed } = permanentNames(root);
  if (!names.includes(name)) return null;
  const why = listed
    ? 'listed in pipeline/branch/permanent.txt'
    : 'a default permanent name; list yours in pipeline/branch/permanent.txt';
  return `branch: ${branch} would use the environment ${name}, which is permanent (${why}) — rename the branch.\n`;
}

/**
 * The fields of a pull request sweepDecisions reads, as gh's --jq: a page then stays
 * small however long its pull requests' descriptions are. An answer that is not a
 * list passes through, so listPullRequests still says so.
 */
export const PULL_FIELDS = 'if type == "array" then map({number, closed_at, head: {ref: .head.ref}}) else . end';

const SWEEP_CLOSED_PAGES = 10;

/**
 * Every pull request in one state, a page of 100 at a time and never with
 * `--paginate`: until a page holds fewer than 100, or after `maxPages`.
 * @param {string} repository owner/name
 * @param {string} query the list's query before `&per_page`
 * @param {number} [maxPages]
 * @returns {{ value?: object[], error?: string }}
 */
function listPullRequests(repository, query, maxPages = Infinity) {
  const pulls = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const path = `repos/${repository}/pulls?${query}&per_page=100&page=${page}`;
    const answer = askGitHub(['api', path, '--jq', PULL_FIELDS]);
    if (answer.error) return answer;
    if (!Array.isArray(answer.value)) return { error: `gh api ${path}: the answer is not a list` };
    pulls.push(...answer.value);
    if (answer.value.length < 100) break;
  }
  return { value: pulls };
}

/**
 * `branch sweep [--dry-run]`: removes, through remove.sh, each environment
 * pipeline/branch/list.sh prints that sweepDecisions says to remove, and prints
 * one line per environment. Without list.sh it sweeps nothing and exits 0.
 * list.sh runs before GitHub is asked, so a pull request opened meanwhile is seen
 * as open. When list.sh fails or the pull requests cannot be listed, nothing is
 * removed and it exits 1; a failed removal is reported and the sweep goes on,
 * exiting 1 at the end.
 * @param {string} root
 * @param {string[]} args
 * @returns {number}
 */
function sweepCommand(root, args) {
  const unknown = args.find((arg) => arg !== '--dry-run');
  if (unknown !== undefined || args.length > 1) {
    process.stderr.write(`branch: unknown argument ${unknown ?? args[1]}\n`);
    return 2;
  }
  const dryRun = args.length === 1;
  const slot = branchSlot(root);
  if (slot.error) {
    process.stderr.write(`${slot.error}\n`);
    return 1;
  }
  if (slot.slot === 'empty') {
    process.stdout.write('branch: empty — no pipeline/branch/\n');
    return 0;
  }
  const listScript = join(root, 'pipeline', 'branch', 'list.sh');
  if (!existsSync(listScript)) {
    process.stdout.write('branch sweep: no pipeline/branch/list.sh, so nothing is swept — fill it to remove the environments of closed pull requests\n');
    return 0;
  }
  const repository = process.env.GITHUB_REPOSITORY;
  if (!repository) {
    process.stderr.write('branch sweep: needs GITHUB_REPOSITORY\n');
    return 1;
  }
  const env = stageEnv();
  if (!env) return 1;
  const listedRun = spawnSync('bash', [listScript], {
    cwd: root,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  if (listedRun.status !== 0) {
    process.stderr.write(`branch sweep: pipeline/branch/list.sh exited ${listedRun.status ?? 1}, so nothing is removed\n`);
    return 1;
  }
  const listed = [];
  for (const line of listedRun.stdout.split('\n')) {
    const name = line.trim().toLowerCase();
    if (name === '' || name.startsWith('#') || listed.includes(name)) continue;
    listed.push(name);
  }
  if (listed.length === 0) {
    process.stdout.write('branch sweep: list.sh listed no environments\n');
    return 0;
  }
  const open = listPullRequests(repository, 'state=open');
  const closed = open.error ? open
    : listPullRequests(repository, 'state=closed&sort=updated&direction=desc', SWEEP_CLOSED_PAGES);
  if (closed.error) {
    process.stderr.write(`branch sweep: could not list pull requests, so nothing is removed: ${closed.error}\n`);
    return 1;
  }
  const decisions = sweepDecisions({
    listed,
    permanent: permanentNames(root).names,
    open: open.value,
    closed: closed.value,
    now: new Date(),
  });
  let failed = false;
  for (const entry of decisions) {
    if (entry.action === 'keep') {
      process.stdout.write(`branch sweep: ${entry.name} kept — ${entry.reason}\n`);
      continue;
    }
    if (dryRun) {
      process.stdout.write(`branch sweep: ${entry.name} would be removed — ${entry.reason}\n`);
      continue;
    }
    const removeEnv = stageEnv();
    if (!removeEnv) return 1;
    removeEnv.TROPIS_ENVIRONMENT = entry.name;
    removeEnv.TROPIS_BRANCH = entry.branch;
    const status = runScript(root, join(root, 'pipeline', 'branch', 'remove.sh'), removeEnv);
    if (status === 0) {
      process.stdout.write(`branch sweep: ${entry.name} removed — ${entry.reason}\n`);
    } else {
      failed = true;
      process.stdout.write(`branch sweep: ${entry.name} not removed — remove.sh exited ${status}\n`);
    }
  }
  return failed ? 1 : 0;
}

const COMMIT_PATTERN = /^[0-9a-f]{40}$/;

/**
 * `branch ready <branch> [--summary <file>]`: makes the pull request's
 * environment run the checked-out commit and does nothing more. Refuses a
 * branch with no open pull request, or whose pull request is prose alone,
 * because an environment made for either would never be removed. Asks the
 * optional slot script `pipeline/branch/deployed.sh` which full commit the
 * environment runs (nothing when it has none): creates and deploys, deploys,
 * or runs nothing. Prints one line, and appends it to the summary file.
 * @param {string} root
 * @param {string | undefined} branch
 * @param {string[]} rest
 * @returns {number}
 */
function readyCommand(root, branch, rest) {
  let summary;
  if (rest.length > 0) {
    if (rest[0] === '--if-open') {
      process.stderr.write('branch: --if-open is for create only\n');
      return 2;
    }
    if (rest[0] !== '--summary') {
      process.stderr.write(`branch: unknown argument ${rest[0]}\n`);
      return 2;
    }
    if (rest[1] === undefined || rest[1] === '') {
      process.stderr.write('branch: --summary needs a file\n');
      return 2;
    }
    if (rest.length > 2) {
      process.stderr.write(`branch: unknown argument ${rest[2]}\n`);
      return 2;
    }
    summary = rest[1];
  }
  const slot = branchSlot(root);
  if (slot.error) {
    process.stderr.write(`${slot.error}\n`);
    return 1;
  }
  if (slot.slot === 'empty') {
    process.stderr.write('branch: ready needs pipeline/branch/\n');
    return 1;
  }
  const deployed = join(root, 'pipeline', 'branch', 'deployed.sh');
  if (!existsSync(deployed)) {
    process.stderr.write('branch: ready needs pipeline/branch/deployed.sh, which prints the commit the environment runs, or nothing when it has none\n');
    return 1;
  }
  const refusal = permanentRefusal(root, branch);
  if (refusal) {
    process.stderr.write(refusal);
    return 1;
  }
  const resolved = resolveEnvironment(root, branch, { checkCollision: true });
  if (resolved.message) process.stderr.write(resolved.message);
  if (resolved.status) return resolved.status;
  const repository = process.env.GITHUB_REPOSITORY;
  if (!repository) {
    process.stderr.write('branch: ready needs GITHUB_REPOSITORY\n');
    return 1;
  }
  const owner = repository.split('/')[0];
  const answer = askGitHub([
    'api', '-X', 'GET', `repos/${repository}/pulls`,
    '-f', 'state=open', '-f', `head=${owner}:${branch}`,
  ]);
  if (answer.error || !Array.isArray(answer.value)) {
    const why = answer.error ?? 'the answer is not a list';
    process.stderr.write(`branch: could not tell whether ${branch} has an open pull request: ${why}\n`);
    return 1;
  }
  if (answer.value.length === 0) {
    process.stderr.write(`branch: ${branch} has no open pull request, so it has no environment to test in. Open one first: an environment made without one would never be removed.\n`);
    return 1;
  }
  const pull = answer.value[0];
  const prose = pullRequestProse(root, { base: pull?.base?.sha, head: pull?.head?.sha });
  if (prose === true) {
    process.stderr.write(`branch: pull request #${pull.number} is prose alone, so it gets no environment and its close would remove none\n`);
    return 1;
  }
  const headRun = git(root, ['rev-parse', 'HEAD']);
  const head = headRun.stdout.trim();
  const env = stageEnv();
  if (!env) return 1;
  env.TROPIS_ENVIRONMENT = resolved.name;
  env.TROPIS_BRANCH = branch;
  const installed = installPackages(root, env);
  if (installed !== 0) return installed;
  const asked = spawnSync('bash', [deployed], {
    cwd: root, env, encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'],
  });
  if ((asked.status ?? 1) !== 0) {
    process.stderr.write('branch: deployed.sh failed\n');
    return 1;
  }
  const printed = asked.stdout.trim();
  if (printed !== '' && !COMMIT_PATTERN.test(printed)) {
    process.stderr.write(`branch: deployed.sh printed ${printed}, not a full commit or nothing\n`);
    return 1;
  }
  const slotScript = (name) => join(root, 'pipeline', 'branch', `${name}.sh`);
  let line;
  if (printed === head) {
    line = `branch: ${resolved.name} already runs ${head}; nothing deployed`;
  } else {
    if (printed === '') {
      const created = runScript(root, slotScript('create'), env);
      if (created !== 0) return created;
      line = `branch: ${resolved.name} had no environment; created it and deployed ${head}`;
    } else {
      line = `branch: ${resolved.name} ran ${printed}; deployed ${head}`;
    }
    const status = runScript(root, slotScript('deploy'), env);
    if (status !== 0) return status;
  }
  process.stdout.write(`${line}\n`);
  if (summary !== undefined) appendFileSync(summary, `${line}\n`);
  return 0;
}

/**
 * Runs `pipeline/branch/<action>.sh` with the stage environment plus
 * `TROPIS_ENVIRONMENT` and `TROPIS_BRANCH`. Remove does not check for a
 * colliding name: the environment may already exist to be deleted. All three
 * refuse a branch whose environment is permanent, before origin is listed or
 * any script runs. An empty slot prints one line and exits 0. `create
 * <branch> --if-open <number>` first asks GitHub whether that pull request is
 * still open and creates nothing, exiting 0, when it is not; when GitHub
 * cannot say it exits 1. It then labels the pull request `tropis-environment`
 * before `create.sh` and exits 1, creating nothing, when it cannot. `sweep`
 * takes no branch: see sweepCommand.
 * @param {string} root
 * @param {string | undefined} action
 * @param {string | undefined} branch
 * @param {string[]} [rest] arguments after the branch
 * @returns {number}
 */
function branchCommand(root, action, branch, rest = []) {
  if (action === 'sweep') return sweepCommand(root, branch === undefined ? rest : [branch, ...rest]);
  if (!BRANCH_ACTIONS.includes(action) && action !== 'ready') {
    process.stderr.write('branch: action must be create, deploy, remove, ready or sweep\n');
    return 2;
  }
  if (action === 'ready') return readyCommand(root, branch, rest);
  let openNumber;
  if (rest.length > 0) {
    if (rest[0] !== '--if-open') {
      process.stderr.write(`branch: unknown argument ${rest[0]}\n`);
      return 2;
    }
    if (action !== 'create') {
      process.stderr.write('branch: --if-open is for create only\n');
      return 2;
    }
    if (!/^[0-9]+$/.test(rest[1] ?? '')) {
      process.stderr.write('branch: --if-open needs a pull request number\n');
      return 2;
    }
    if (rest.length > 2) {
      process.stderr.write(`branch: unknown argument ${rest[2]}\n`);
      return 2;
    }
    openNumber = rest[1];
  }
  const slot = branchSlot(root);
  if (slot.error) {
    process.stderr.write(`${slot.error}\n`);
    return 1;
  }
  if (slot.slot === 'empty') {
    process.stdout.write('branch: empty — no pipeline/branch/\n');
    return 0;
  }
  const refusal = permanentRefusal(root, branch);
  if (refusal) {
    process.stderr.write(refusal);
    return 1;
  }
  const resolved = resolveEnvironment(root, branch, { checkCollision: action !== 'remove' });
  if (resolved.message) process.stderr.write(resolved.message);
  if (resolved.status) return resolved.status;
  if (openNumber !== undefined) {
    const repository = process.env.GITHUB_REPOSITORY;
    if (!repository) {
      process.stderr.write('branch: --if-open needs GITHUB_REPOSITORY\n');
      return 1;
    }
    const answer = askGitHub(['api', `repos/${repository}/pulls/${openNumber}`]);
    const state = answer.value?.state;
    if (answer.error || typeof state !== 'string') {
      const why = answer.error ?? 'the answer has no state';
      process.stderr.write(`branch: could not tell whether pull request #${openNumber} is open: ${why}\n`);
      return 1;
    }
    if (state !== 'open') {
      process.stdout.write(`branch: pull request #${openNumber} is ${state}, so its environment is not created\n`);
      return 0;
    }
    const labelled = askGitHub([
      'api', '-X', 'POST', `repos/${repository}/issues/${openNumber}/labels`,
      '-f', `labels[]=${ENVIRONMENT_LABEL}`,
    ]);
    if (labelled.error) {
      process.stderr.write(
        `branch: could not label pull request #${openNumber} ${ENVIRONMENT_LABEL}, so its environment is not created: ${labelled.error}\n` +
          'The label is what starts the job that removes the environment when the pull request closes. Grant pull-requests: write to the job that calls the pipeline, as .tropis/templates/pipeline-caller.yml does.\n',
      );
      return 1;
    }
    process.stdout.write(`branch: labelled pull request #${openNumber} ${ENVIRONMENT_LABEL}\n`);
  }
  const env = stageEnv();
  if (!env) return 1;
  env.TROPIS_ENVIRONMENT = resolved.name;
  env.TROPIS_BRANCH = branch;
  return runScript(root, join(root, 'pipeline', 'branch', `${action}.sh`), env);
}

function projectRoot() {
  const result = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (result.status !== 0) return null;
  return result.stdout.trim();
}

/**
 * Environment for a stage. A JSON object in `TROPIS_SECRETS` supplies
 * variables the stage does not already have. The payload itself is never
 * passed on, and nothing here writes it.
 * @returns {NodeJS.ProcessEnv | null}
 */
function stageEnv() {
  const env = { ...process.env };
  const raw = env.TROPIS_SECRETS;
  delete env.TROPIS_SECRETS;
  if (raw === undefined) return env;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    process.stderr.write('pipeline: TROPIS_SECRETS is not a JSON object\n');
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    process.stderr.write('pipeline: TROPIS_SECRETS is not a JSON object\n');
    return null;
  }
  for (const [key, value] of Object.entries(parsed)) {
    if (key === 'TROPIS_SECRETS' || env[key] !== undefined || value == null) continue;
    env[key] = String(value);
  }
  return env;
}

const KEEP_EOF = 'TROPIS_KEEP_EOF';
const LOCK_NAMES = ['package-lock.json', 'npm-shrinkwrap.json'];

/**
 * What a job keeps between runs, and the cache key it keeps it under. Pure: `read(path)`
 * returns a file's bytes relative to the root, or null when it is absent. `keepText` is
 * pipeline/keep.txt or null. Returns `{ key: '' , reason }` when nothing is kept,
 * `{ error }` for a malformed keep.txt, and otherwise `{ key, paths }`.
 * @param {{ installScript: boolean, lockFiles: string[], keepText: string | null,
 *   read: (path: string) => Buffer | null, env: Record<string, string | undefined>, node: string }} input
 */
export function keepPlan({ installScript, lockFiles, keepText, read, env, node }) {
  if (!installScript) return { key: '', reason: 'keep: no pipeline/install.sh, nothing kept' };
  const locks = lockFiles
    .filter((path) => LOCK_NAMES.includes(path.split('/').at(-1)))
    .filter((path) => !path.startsWith('.tropis/') && !path.split('/').includes('node_modules'))
    .sort();
  const kept = [];
  if (keepText !== null) {
    const lines = keepText.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].trim();
      if (line === '' || line.startsWith('#')) continue;
      const fields = line.split(/\s+/);
      if (fields.length !== 2) {
        return { error: `keep: pipeline/keep.txt line ${i + 1}: expected a path and the file its version is read from` };
      }
      if (read(fields[1]) === null) return { error: `keep: pipeline/keep.txt line ${i + 1}: no file ${fields[1]}` };
      kept.push({ path: fields[0], version: fields[1] });
    }
  }
  if (locks.length === 0 && kept.length === 0) {
    return { key: '', reason: 'keep: no lock file and no pipeline/keep.txt line, nothing kept' };
  }
  const hash = createHash('sha256');
  const inputs = ['pipeline/install.sh', ...locks, ...(keepText === null ? [] : ['pipeline/keep.txt']), ...kept.map((k) => k.version)];
  for (const path of inputs) {
    hash.update(`file:${path}\n`);
    hash.update(read(path) ?? Buffer.alloc(0));
    hash.update('\n');
  }
  const os = env.RUNNER_OS || process.platform;
  const arch = env.RUNNER_ARCH || process.arch;
  const image = env.ImageOS ? `-${env.ImageOS}` : '';
  const paths = [
    ...locks.map((path) => (path.includes('/') ? `${path.slice(0, path.lastIndexOf('/'))}/node_modules` : 'node_modules')),
    ...kept.map((k) => k.path),
  ];
  return { key: `tropis-packages-${os}-${arch}${image}-node${node}-${hash.digest('hex')}`, paths };
}

/** `pipeline.mjs keep`: prints key= and paths for $GITHUB_OUTPUT. */
function keepCommand(root) {
  const readAt = (path) => {
    const abs = join(root, path);
    return statSync(abs, { throwIfNoEntry: false })?.isFile() ? readFileSync(abs) : null;
  };
  const listed = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' });
  if (listed.status !== 0) {
    process.stderr.write(`keep: git ls-files failed\n${listed.stderr}`);
    return 1;
  }
  const keepAt = readAt(join('pipeline', 'keep.txt'));
  const plan = keepPlan({
    installScript: existsSync(join(root, 'pipeline', 'install.sh')),
    lockFiles: listed.stdout.split('\0').filter(Boolean),
    keepText: keepAt === null ? null : keepAt.toString('utf8'),
    read: readAt,
    env: process.env,
    node: process.versions.node,
  });
  if (plan.error) {
    process.stderr.write(`${plan.error}\n`);
    return 1;
  }
  if (plan.key === '') {
    process.stderr.write(`${plan.reason}\n`);
    process.stdout.write('key=\n');
    return 0;
  }
  process.stdout.write(`key=${plan.key}\npaths<<${KEEP_EOF}\n${plan.paths.join('\n')}\n${KEEP_EOF}\n`);
  return 0;
}

let packagesInstalled = false;
let readyReported = false;

/**
 * Runs pipeline/install.sh once per job, before the first project script, unless the
 * packages are ready: TROPIS_PACKAGES_READY=true (the workflow sets it on an exact cache
 * hit) or an install earlier in this process. A successful install appends the variable
 * to $GITHUB_ENV, so a later pipeline.mjs call in the same job does not install again.
 * @returns {number} 0, or the failed install's status
 */
function installPackages(root, env) {
  const install = join(root, 'pipeline', 'install.sh');
  if (!existsSync(install)) return 0;
  if (packagesInstalled || process.env.TROPIS_PACKAGES_READY === 'true') {
    if (!readyReported) process.stdout.write('install: packages ready, pipeline/install.sh not run\n');
    readyReported = true;
    return 0;
  }
  process.stdout.write('install: pipeline/install.sh\n');
  const ran = spawnSync('bash', [install], { cwd: root, env, stdio: 'inherit' });
  const status = ran.status ?? 1;
  if (status !== 0) {
    process.stderr.write('install: pipeline/install.sh failed\n');
    return status;
  }
  packagesInstalled = true;
  readyReported = true;
  if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, 'TROPIS_PACKAGES_READY=true\n');
  return 0;
}

function runScript(root, script, env) {
  const installed = installPackages(root, env);
  if (installed !== 0) return installed;
  const ran = spawnSync('bash', [script], { cwd: root, env, stdio: 'inherit' });
  return ran.status ?? 1;
}

/**
 * Exit status of one stage, run from the project root. `--branch <branch>`
 * after `end-to-end` runs the stage as `branch deploy` runs its script, with
 * `TROPIS_ENVIRONMENT` and `TROPIS_BRANCH` set, and refuses as `branch` does
 * when the slot is empty or partial, the branch's environment is permanent,
 * or its name collides or cannot be made. `--file <path>` (a regular file
 * inside the project) and `--titles <pattern>` (only with `--file`) select one
 * end-to-end test: the stage sees `TROPIS_TEST_FILE` and `TROPIS_TEST_TITLES`.
 * Without them both variables are removed from the stage's environment, so a
 * selection inherited from the caller's shell never reaches it. Each option
 * may be given once, in any order.
 * @param {string} root
 * @param {string | undefined} stage
 * @param {string[]} [rest] arguments after the stage
 * @returns {number}
 */
function runCommand(root, stage, rest = []) {
  if (!STAGES.includes(stage)) {
    process.stderr.write(`pipeline: unknown stage ${stage ?? ''}. Stages: ${STAGES.join(', ')}\n`);
    return 2;
  }
  let branch;
  let file;
  let titles;
  for (let i = 0; i < rest.length; i += 1) {
    const option = rest[i];
    const repeated = (option === '--branch' && branch !== undefined)
      || (option === '--file' && file !== undefined)
      || (option === '--titles' && titles !== undefined);
    if (!['--branch', '--file', '--titles'].includes(option) || repeated) {
      process.stderr.write(`run: unknown argument ${option}\n`);
      return 2;
    }
    if (stage !== 'end-to-end') {
      process.stderr.write(`run: ${option} is for end-to-end only\n`);
      return 2;
    }
    const value = rest[i + 1];
    const noun = { '--branch': 'a branch', '--file': 'a path', '--titles': 'a pattern' }[option];
    if (value === undefined || value === '') {
      process.stderr.write(`run: ${option} needs ${noun}\n`);
      return 2;
    }
    if (option === '--branch') branch = value;
    if (option === '--file') file = value;
    if (option === '--titles') titles = value;
    i += 1;
  }
  if (titles !== undefined && file === undefined) {
    process.stderr.write('run: --titles needs --file\n');
    return 2;
  }
  if (file !== undefined) {
    const segments = file.split(/[\\/]/);
    if (isAbsolute(file) || segments.includes('..')) {
      process.stderr.write(`run: --file ${file} is not a path inside the project\n`);
      return 2;
    }
    let isFile = false;
    try {
      isFile = statSync(join(root, file)).isFile();
    } catch {
      isFile = false;
    }
    if (!isFile) {
      process.stderr.write(`run: --file ${file} is not a file\n`);
      return 2;
    }
  }
  let environment;
  if (branch !== undefined) {
    const slot = branchSlot(root);
    if (slot.error) {
      process.stderr.write(`${slot.error}\n`);
      return 1;
    }
    if (slot.slot === 'empty') {
      process.stderr.write('run: --branch needs pipeline/branch/\n');
      return 1;
    }
    const refusal = permanentRefusal(root, branch);
    if (refusal) {
      process.stderr.write(refusal);
      return 1;
    }
    const resolved = resolveEnvironment(root, branch, { checkCollision: true });
    if (resolved.message) process.stderr.write(resolved.message);
    if (resolved.status) return resolved.status;
    environment = resolved.name;
  }
  const env = stageEnv();
  if (!env) return 1;
  if (branch !== undefined) {
    env.TROPIS_ENVIRONMENT = environment;
    env.TROPIS_BRANCH = branch;
  }
  delete env.TROPIS_TEST_FILE;
  delete env.TROPIS_TEST_TITLES;
  if (file !== undefined) env.TROPIS_TEST_FILE = file;
  if (titles !== undefined) env.TROPIS_TEST_TITLES = titles;
  const script = join(root, 'pipeline', `${stage}.sh`);
  if (stage === 'framework') {
    const tests = spawnSync('npm', ['--prefix', '.tropis', 'test'], { cwd: root, env, stdio: 'inherit' });
    if ((tests.status ?? 1) !== 0) return tests.status ?? 1;
    if (!existsSync(script)) return 0;
    return runScript(root, script, env);
  }
  if (!existsSync(script)) {
    process.stdout.write(`${stage}: empty — no pipeline/${stage}.sh\n`);
    return 0;
  }
  return runScript(root, script, env);
}

function parseGateArgs(argv) {
  let event;
  let summary;
  let branch = 'empty';
  let planFromStdin = false;
  const results = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--plan') {
      if (argv[i + 1] !== '-') return { error: 'gate: --plan reads the plan from stdin' };
      planFromStdin = true;
      i += 1;
    } else if (arg === '--event') {
      event = argv[i + 1];
      if (event === undefined) return { error: 'gate: --event needs push or pull_request' };
      i += 1;
    } else if (arg === '--branch') {
      branch = argv[i + 1];
      if (branch !== 'filled' && branch !== 'empty') return { error: 'gate: --branch needs filled or empty' };
      i += 1;
    } else if (arg === '--summary') {
      summary = argv[i + 1];
      if (summary === undefined) return { error: 'gate: --summary needs a file' };
      i += 1;
    } else {
      const eq = arg.indexOf('=');
      if (eq === -1) return { error: `gate: unknown argument ${arg}` };
      results[arg.slice(0, eq)] = arg.slice(eq + 1);
    }
  }
  if (!planFromStdin) return { error: 'gate: --plan - is required' };
  if (!event) return { error: 'gate: --event is required' };
  for (const stage of BEFORE_DEPLOY) {
    if (results[stage] === undefined) return { error: `gate: missing result for ${stage}` };
  }
  return { event, summary, results, branch };
}

function readPlan(text) {
  const plan = {};
  for (const line of text.split('\n')) {
    if (line === '') continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    plan[line.slice(0, eq)] = line.slice(eq + 1);
  }
  return plan;
}

/**
 * One stdout line, and the summary table appended to a file or written to
 * stderr. Exits 1 when it holds the deploy, so the gate job is the run's
 * required check: green means the run passed. A plan missing any stage means
 * the plan job did not finish; that is said on stderr and in the summary, no
 * `deploy=` line is printed, and it exits 1. On a pull request, a plan saying
 * `end-to-end-on=environment` needs an `end-to-end-deployed=<result>` argument too, which
 * stands in for the end-to-end result; without it the command exits 2.
 */
function gateCommand({ event, summary, results, branch }) {
  const plan = readPlan(readFileSync(0, 'utf8'));
  if (STAGES.some((stage) => plan[stage] === undefined)) {
    const line = 'gate: no plan — the plan job did not finish, so this run cannot pass.\n';
    process.stderr.write(line);
    if (summary) appendFileSync(summary, line);
    return 1;
  }
  if (event === 'pull_request' && plan['end-to-end-on'] === 'environment' && results['end-to-end-deployed'] === undefined) {
    process.stderr.write('gate: missing result for end-to-end-deployed\n');
    return 2;
  }
  const decision = gateDecision({ plan, results, event, branch });
  const table = summaryTable({ plan, results, event, branch });
  if (summary) appendFileSync(summary, table);
  else process.stderr.write(table);
  process.stdout.write(`deploy=${decision}\n`);
  return decision === 'held' ? 1 : 0;
}

const HOST_OUTSIDE_ACTIONS =
  'host: whether the main branch is gated is read from GitHub, in the pipeline; nothing to check here.';

/**
 * Why the project's main branch is not gated, from `ungated` in
 * `.tropis/project.json`. A missing, unreadable or non-object file, or no key,
 * is no reason. A key that is not a string with words in it is an error.
 * @returns {{ reason: string | null } | { error: string }}
 */
export function ungatedReason(root) {
  let doc;
  try {
    doc = JSON.parse(readFileSync(join(root, '.tropis', 'project.json'), 'utf8'));
  } catch {
    return { reason: null };
  }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc) || !('ungated' in doc)) {
    return { reason: null };
  }
  if (typeof doc.ungated !== 'string' || doc.ungated.trim() === '') {
    return { error: 'host: "ungated" in .tropis/project.json must say why the main branch is not gated, in words.' };
  }
  return { reason: doc.ungated.trim() };
}

/**
 * What keeps the default branch from being gated, in order. Any required check
 * counts, whatever its name, so a renamed job is not punished.
 * @param {{ allow_auto_merge?: unknown }} repository GitHub's answer for the repository
 * A repository answer with no allow_auto_merge is not a gap: GitHub leaves it out
 * for the pipeline's token.
 * @param {Array<{ type?: string }>} rules GitHub's active rules for the default branch
 * @returns {string[]}
 */
export function gateGaps(repository, rules) {
  const types = new Set(rules.map((rule) => rule && rule.type));
  const gaps = [];
  if (!types.has('pull_request')) gaps.push('no pull request is required');
  if (!types.has('required_status_checks')) gaps.push('no check is required');
  if (repository.allow_auto_merge === false) gaps.push('auto-merge is not allowed');
  return gaps;
}

function parseHostArgs(argv) {
  if (argv.length === 0) return {};
  if (argv.length === 2 && argv[0] === '--summary' && argv[1] !== '') return { summary: argv[1] };
  return { error: 'host: the only argument is --summary <file>' };
}

/**
 * gh's answer is held in the spawn buffer, whose 1 MiB default fails with ENOBUFS and
 * no exit status: in one project a page of 100 closed pull requests was about 1.8 MB.
 */
const GH_MAX_BUFFER = 64 * 1024 * 1024;

function askGitHub(args) {
  const result = spawnSync('gh', args, { encoding: 'utf8', maxBuffer: GH_MAX_BUFFER });
  const failure = (why) => ({ error: `could not ask GitHub (gh ${args.join(' ')}): ${why}` });
  if (result.error) return failure(result.error.message);
  if (result.status !== 0) {
    const line = (result.stderr || '').split('\n').map((l) => l.trim()).find((l) => l !== '');
    return failure(line || `gh exited ${result.status}`);
  }
  try {
    return { value: JSON.parse(result.stdout) };
  } catch (error) {
    return failure(error.message);
  }
}

function readHost(repo) {
  const answer = askGitHub(['api', `repos/${repo}`]);
  if (answer.error) return answer;
  const repository = answer.value;
  if (repository === null || typeof repository !== 'object' || typeof repository.default_branch !== 'string') {
    return { error: `could not ask GitHub (gh api repos/${repo}): the answer has no default_branch` };
  }
  const branch = repository.default_branch;
  const rulesArgs = ['api', `repos/${repo}/rules/branches/${encodeURIComponent(branch)}?per_page=100`];
  const rules = askGitHub(rulesArgs);
  if (rules.error) return { branch, error: rules.error };
  if (!Array.isArray(rules.value)) {
    return { branch, error: `could not ask GitHub (gh ${rulesArgs.join(' ')}): the answer is not a list of rules` };
  }
  return {
    branch,
    gaps: gateGaps(repository, rules.value),
    autoMergeKnown: typeof repository.allow_auto_merge === 'boolean',
  };
}

function notGatedText(repo, branch, gaps) {
  const subject = branch ? `the main branch ${branch}` : 'the main branch';
  return [
    `host: ${subject} is not gated: ${gaps.join('; ')}.`,
    'Only rulesets are read: a classic branch protection rule does not count.',
    'If your plan allows it (a public repository, or a private one on GitHub Pro, Team or Enterprise), apply the ruleset Tropis ships:',
    `  gh api repos/${repo}/rulesets -X POST --input .tropis/templates/main-branch-ruleset.json`,
    'and turn on Settings → General → Pull Requests → Allow auto-merge.',
    'Otherwise record why in .tropis/project.json, as "ungated": "<the reason>".',
    '',
  ].join('\n');
}

/**
 * Whether the default branch is gated by GitHub, or the project has said why
 * not. Fails until the branch requires a pull request and a check and GitHub
 * does not say auto-merge is off, or `.tropis/project.json` records `ungated`.
 */
function hostCommand(root, { summary }) {
  const recorded = ungatedReason(root);
  if (recorded.error) {
    process.stderr.write(`${recorded.error}\n`);
    return 1;
  }
  if (recorded.reason !== null) {
    process.stdout.write(`host: the main branch is not gated — ${recorded.reason} (.tropis/project.json)\n`);
    if (summary) {
      appendFileSync(summary, `**The main branch is not gated.** ${recorded.reason} — recorded in .tropis/project.json.\n`);
    }
    return 0;
  }
  const repo = process.env.GITHUB_REPOSITORY || '';
  if (repo === '') {
    process.stderr.write('host: GITHUB_REPOSITORY is not set\n');
    return 1;
  }
  const answer = readHost(repo);
  const gaps = answer.error ? [answer.error] : answer.gaps;
  if (gaps.length === 0) {
    const line = answer.autoMergeKnown
      ? `host: ${answer.branch} requires a pull request and a passing check, and auto-merge is allowed.\n`
      : `host: ${answer.branch} requires a pull request and a passing check. GitHub does not tell the pipeline whether auto-merge is allowed, so that is not checked.\n`;
    process.stdout.write(line);
    if (summary) appendFileSync(summary, line);
    return 0;
  }
  const text = notGatedText(repo, answer.branch, gaps);
  process.stderr.write(text);
  if (summary) appendFileSync(summary, text);
  return 1;
}

const FULL_HASH = /^[0-9a-f]{40}$/;
const PROMOTE_USAGE = 'promote: use check <commit> [--staged <commit>] [--allow <path>]...';

function parsePromoteArgs(argv) {
  if (argv[0] !== 'check' || argv[1] === undefined || argv[1].startsWith('--')) return null;
  const parsed = { commit: argv[1], staged: undefined, allow: [] };
  for (let i = 2; i < argv.length; i += 2) {
    const value = argv[i + 1];
    if (value === undefined) return null;
    if (argv[i] === '--staged') parsed.staged = value;
    else if (argv[i] === '--allow') parsed.allow.push(value);
    else return null;
  }
  return parsed;
}

function isCommit(root, hash) {
  return git(root, ['cat-file', '-e', `${hash}^{commit}`]).status === 0;
}

/** True when `ancestor` is `descendant` or one of its ancestors; null when git fails. */
function contains(root, descendant, ancestor) {
  const result = git(root, ['merge-base', '--is-ancestor', ancestor, descendant]);
  if (result.status === 0) return true;
  if (result.status === 1) return false;
  return null;
}

/**
 * The refusal the promote pipeline runs before it tags, so it is the same in
 * every project: `commit` must be on the main branch (an ancestor of `HEAD`,
 * which is a checkout of it), and where the project deploys to staging, must
 * contain the staged commit and differ from it only in the allowed files.
 * Returns the line to print and the exit status.
 * @param {string} root
 * @param {{ commit: string, staged?: string, allow: string[] }} args
 * @returns {{ status: number, line: string }}
 */
export function promoteCheck(root, { commit, staged, allow }) {
  const refuse = (line) => ({ status: 1, line: `promote: ${line}` });
  for (const hash of [commit, staged]) {
    if (hash !== undefined && !FULL_HASH.test(hash)) return refuse(`"${hash}" is not a full commit hash`);
  }
  for (const hash of [commit, staged]) {
    if (hash !== undefined && !isCommit(root, hash)) return refuse(`${hash} is not a commit here`);
  }
  const onMain = contains(root, 'HEAD', commit);
  if (onMain === null) return refuse('could not compare with HEAD');
  if (!onMain) return refuse(`${commit} is not on the main branch — tag only a commit main holds`);
  if (staged === undefined) {
    const slot = stagingSlot(root);
    if (slot.error) return { status: 1, line: slot.error };
    if (slot.slot === 'filled') {
      return refuse('this project deploys to staging — give --staged <the commit staging was checked on>');
    }
    return { status: 0, line: `promote: ${commit} may be tagged` };
  }
  const holdsStaged = contains(root, commit, staged);
  if (holdsStaged === null) return refuse('could not compare the commit with the staged commit');
  if (!holdsStaged) return refuse(`${commit} does not contain the staged commit ${staged}`);
  const diff = git(root, ['diff', '--name-only', '--no-renames', staged, commit]);
  if (diff.status !== 0) return refuse('could not list what changed since staging');
  const changed = diff.stdout.split('\n').filter((path) => path !== '' && !allow.includes(path));
  if (changed.length > 0) {
    return refuse(`${changed.join(', ')} changed since staging was checked — deploy ${commit} to staging first`);
  }
  return { status: 0, line: `promote: ${commit} may be tagged` };
}

function promoteCommand(root, args) {
  const parsed = parsePromoteArgs(args);
  if (!parsed) {
    process.stderr.write(`${PROMOTE_USAGE}\n`);
    return 2;
  }
  const outcome = promoteCheck(root, parsed);
  if (outcome.status === 0) process.stdout.write(`${outcome.line}\n`);
  else process.stderr.write(`${outcome.line}\n`);
  return outcome.status;
}

/**
 * Whether a run's jobs show a green gate: a job named `gate`, or ending in
 * `/ gate` (a called workflow's jobs are named `<caller job> / <job>`), that
 * concluded `success`; or a job named `plan`, or ending in `/ plan`, whose step
 * `gate` concluded `success`. The plan job decides the gate when the plan starts
 * no stage job and nothing deploys, and the gate job is then skipped. The run's
 * own conclusion is not used: a closed pull request's run is `success` with
 * every stage skipped.
 * @param {{ name?: string, conclusion?: string, steps?: { name?: string, conclusion?: string }[] }[]} jobs
 * @returns {boolean}
 */
export function gateIsGreen(jobs) {
  const named = (job, name) => job.name === name || String(job.name).endsWith(`/ ${name}`);
  return jobs.some((job) => (named(job, 'gate') && job.conclusion === 'success')
    || (named(job, 'plan') && (job.steps ?? []).some((step) => step.name === 'gate' && step.conclusion === 'success')));
}

/** Runs whose head commit came from `repository` (owner/name). */
export function runsFromRepository(runs, repository) {
  return runs.filter((run) => run.head_repository?.full_name === repository);
}

/**
 * The first run, newest first, with a green gate. `jobsOf(run)` returns
 * `{ jobs }` or `{ error, permission? }`; an error ends the search, carrying the permission.
 * @returns {{ run?: object, error?: string, permission?: string }}
 */
export function firstGreenRun(runs, jobsOf) {
  for (const run of runs) {
    const answer = jobsOf(run);
    if (answer.error) return { error: answer.error, permission: answer.permission };
    if (gateIsGreen(answer.jobs)) return { run };
  }
  return {};
}

const PASSED_USAGE = 'passed: use --branch <ref> --repository <owner/name>, or --merged <commit>';

function parsePassedArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 2) {
    const arg = argv[i];
    const value = argv[i + 1];
    if (!['--branch', '--repository', '--merged', '--summary'].includes(arg)
      || value === undefined || value === '') return { error: PASSED_USAGE };
    opts[arg.slice(2)] = value;
  }
  const byBranch = opts.branch !== undefined && opts.repository !== undefined && opts.merged === undefined;
  const byMerge = opts.merged !== undefined && opts.branch === undefined && opts.repository === undefined;
  if (!byBranch && !byMerge) return { error: PASSED_USAGE };
  return { opts };
}

const PASSED_ACTIONS = 'actions: read';
const PASSED_PULLS = 'pull-requests: read';

/**
 * The warning for a lookup GitHub refused or could not answer. Names the token
 * permission the request needs, which is what a private repository withholds by default.
 */
function passedWarning(permission) {
  return 'The check for code that already passed could not ask GitHub, so nothing was skipped '
    + `and every stage ran. The job's token needs \`${permission}\`: grant it in the workflow `
    + 'that calls the pipeline, as `.tropis/templates/pipeline-caller.yml` does. '
    + '`node .tropis/scripts/pipeline.mjs permissions` says what to add.';
}

/**
 * Asks GitHub for a commit whose code passed this workflow, for a pull
 * request branch or for the commit a pull request merged as. Never throws:
 * `{ commit, line }` or `{ line }` only, and `line` always says what was found
 * or why nothing was. When a request GitHub could not answer is the reason,
 * `warning` also names the token permission that request needs.
 * @returns {{ commit?: string, line: string, warning?: string }}
 */
function findPassed(opts, env) {
  const nothing = (why) => ({ line: `passed: ${why}` });
  const failed = (error, permission) => {
    const result = nothing(`${error}; nothing is skipped`);
    if (permission) result.warning = passedWarning(permission);
    return result;
  };
  const repo = env.GITHUB_REPOSITORY;
  if (env.GITHUB_ACTIONS !== 'true') return nothing('not in GitHub Actions, so nothing is skipped');
  if (!repo) return nothing('GITHUB_REPOSITORY is not set; nothing is skipped');
  if (!env.GITHUB_RUN_ID) return nothing('GITHUB_RUN_ID is not set; nothing is skipped');
  /** A request that could not be asked carries the permission it needs; a wrong shape does not. */
  const ask = (path, permission) => {
    const answer = askGitHub(['api', path]);
    return answer.error ? { error: answer.error, permission } : answer;
  };
  const own = ask(`repos/${repo}/actions/runs/${env.GITHUB_RUN_ID}`, PASSED_ACTIONS);
  if (own.error) return failed(own.error, own.permission);
  const workflow = own.value?.workflow_id;
  if (workflow === undefined) return failed('this run has no workflow_id');
  const listRuns = (query) => {
    const answer = ask(`repos/${repo}/actions/workflows/${workflow}/runs?event=pull_request&${query}&per_page=10`, PASSED_ACTIONS);
    if (answer.error) return answer;
    if (!Array.isArray(answer.value?.workflow_runs)) return { error: 'the list of runs had an unexpected shape' };
    return { runs: answer.value.workflow_runs };
  };
  const jobsOf = (run) => {
    const answer = ask(`repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`, PASSED_ACTIONS);
    if (answer.error) return answer;
    if (!Array.isArray(answer.value?.jobs)) return { error: 'the list of jobs had an unexpected shape' };
    return { jobs: answer.value.jobs };
  };
  const short = (hash) => String(hash).slice(0, 7);

  if (opts.merged === undefined) {
    const listed = listRuns(`branch=${encodeURIComponent(opts.branch)}`);
    if (listed.error) return failed(listed.error, listed.permission);
    const found = firstGreenRun(runsFromRepository(listed.runs, opts.repository), jobsOf);
    if (found.error) return failed(found.error, found.permission);
    if (!found.run) return nothing('no green run of this pull request, so it is planned from the whole diff');
    return { commit: found.run.head_sha, line: `passed: run ${found.run.id} passed at ${short(found.run.head_sha)}` };
  }

  const pulls = ask(`repos/${repo}/commits/${opts.merged}/pulls`, PASSED_PULLS);
  if (pulls.error) return failed(pulls.error, pulls.permission);
  if (!Array.isArray(pulls.value)) return failed('the list of pull requests had an unexpected shape');
  const pull = pulls.value.find((candidate) => candidate.merge_commit_sha === opts.merged);
  if (!pull) return nothing(`${short(opts.merged)} was not merged from a pull request, so every stage runs`);
  const head = pull.head?.sha;
  if (!head) return failed('the pull request has no head commit');
  const listed = listRuns(`head_sha=${encodeURIComponent(head)}`);
  if (listed.error) return failed(listed.error, listed.permission);
  const found = firstGreenRun(listed.runs, jobsOf);
  if (found.error) return failed(found.error, found.permission);
  if (!found.run) return nothing(`pull request #${pull.number} has no green run at ${short(head)}, so every stage runs`);
  return { commit: head, line: `passed: pull request #${pull.number} passed at ${short(head)}` };
}

function passedCommand(argv) {
  const parsed = parsePassedArgs(argv);
  if (parsed.error) {
    process.stderr.write(`${parsed.error}\n`);
    return 2;
  }
  const result = findPassed(parsed.opts, process.env);
  process.stderr.write(`${result.line}\n`);
  if (result.warning) process.stderr.write(`${result.warning}\n`);
  if (parsed.opts.summary) {
    const alert = result.warning ? `> [!WARNING]\n> ${result.warning}\n\n` : '';
    appendFileSync(parsed.opts.summary, `${result.line}\n\n${alert}`);
  }
  if (result.commit) process.stdout.write(`${result.commit}\n`);
  return 0;
}

/** Whether a run's jobs show the environment created: `branch-create` (or `… / branch-create`) concluded `success`. */
function createdEnvironment(jobs) {
  return jobs.some((job) => (job.name === 'branch-create' || String(job.name).endsWith('/ branch-create'))
    && job.conclusion === 'success');
}

/**
 * Whether an earlier run's creation of the environment may have been cut short
 * by a cancel. `runs` are this branch's earlier pull request runs, newest first,
 * the current run excluded. A run that created the environment answers no; a run
 * cancelled or not completed says nothing, and the next older one is asked; any
 * other completed run answers no, since the rule `createDecision` applies held
 * from it on. No run left answers yes. `jobsOf(run)` returns `{ jobs }` or
 * `{ error, permission? }`; an error ends the walk, carrying the permission.
 * @returns {{ cancelled: boolean, line: string } | { error: string, permission?: string }}
 */
export function cancelledCreateDecision(runs, jobsOf) {
  for (const run of runs) {
    const answer = jobsOf(run);
    if (answer.error) return { error: answer.error, permission: answer.permission };
    if (createdEnvironment(answer.jobs)) {
      return { cancelled: false, line: `cancelled-create: run ${run.id} created the environment` };
    }
    if (run.conclusion === 'cancelled' || run.status !== 'completed') continue;
    return {
      cancelled: false,
      line: `cancelled-create: run ${run.id} finished without a cancel, so the push decides as before`,
    };
  }
  return {
    cancelled: true,
    line: 'cancelled-create: no earlier run shows the environment created and none finished without a cancel, so this run creates it',
  };
}

const CANCELLED_CREATE_USAGE = 'cancelled-create: use --branch <ref> --repository <owner/name> [--summary <file>]';

function parseCancelledCreateArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 2) {
    const arg = argv[i];
    const value = argv[i + 1];
    if (!['--branch', '--repository', '--summary'].includes(arg)
      || value === undefined || value === '') return { error: CANCELLED_CREATE_USAGE };
    opts[arg.slice(2)] = value;
  }
  if (opts.branch === undefined || opts.repository === undefined) return { error: CANCELLED_CREATE_USAGE };
  return { opts };
}

function cancelledCreateWarning(permission) {
  return 'The pipeline could not ask GitHub whether an earlier run\'s creation of the environment '
    + 'was cancelled, so this run creates the environment again. The job\'s token needs '
    + `\`${permission}\`: grant it in the workflow that calls the pipeline, as `
    + '`.tropis/templates/pipeline-caller.yml` does. '
    + '`node .tropis/scripts/pipeline.mjs permissions` says what to add.';
}

/**
 * Asks GitHub whether an earlier run of this pull request's branch may have had
 * its creation of the environment cancelled. Never throws: `{ yes, line }`, with
 * `warning` when GitHub could not answer, which answers yes.
 * @returns {{ yes: boolean, line: string, warning?: string }}
 */
function findCancelledCreate(opts, env) {
  const no = (why) => ({ yes: false, line: `cancelled-create: ${why}` });
  const failed = (error, permission = PASSED_ACTIONS) => ({
    yes: true,
    line: `cancelled-create: ${error}; the environment is created again`,
    warning: cancelledCreateWarning(permission),
  });
  const repo = env.GITHUB_REPOSITORY;
  if (env.GITHUB_ACTIONS !== 'true') return no('not in GitHub Actions, so nothing is asked');
  if (!repo) return no('GITHUB_REPOSITORY is not set, so nothing is asked');
  if (!env.GITHUB_RUN_ID) return no('GITHUB_RUN_ID is not set, so nothing is asked');
  const root = projectRoot();
  if (!root) return no('not a git repository, so nothing is asked');
  const slot = branchSlot(root);
  if (slot.slot !== 'filled') return no('pipeline/branch/ is not filled, so there is no environment to ask about');
  const ask = (path) => {
    const answer = askGitHub(['api', path]);
    return answer.error ? { error: answer.error, permission: PASSED_ACTIONS } : answer;
  };
  const own = ask(`repos/${repo}/actions/runs/${env.GITHUB_RUN_ID}`);
  if (own.error) return failed(own.error, own.permission);
  const workflow = own.value?.workflow_id;
  if (workflow === undefined) return failed('this run has no workflow_id');
  const listed = ask(`repos/${repo}/actions/workflows/${workflow}/runs?event=pull_request&branch=${encodeURIComponent(opts.branch)}&per_page=10`);
  if (listed.error) return failed(listed.error, listed.permission);
  if (!Array.isArray(listed.value?.workflow_runs)) return failed('the list of runs had an unexpected shape');
  const runs = runsFromRepository(listed.value.workflow_runs, opts.repository)
    .filter((run) => String(run.id) !== String(env.GITHUB_RUN_ID));
  const jobsOf = (run) => {
    const answer = ask(`repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`);
    if (answer.error) return answer;
    if (!Array.isArray(answer.value?.jobs)) return { error: 'the list of jobs had an unexpected shape' };
    return { jobs: answer.value.jobs };
  };
  const decided = cancelledCreateDecision(runs, jobsOf);
  if (decided.error) return failed(decided.error, decided.permission);
  return { yes: decided.cancelled, line: decided.line };
}

function cancelledCreateCommand(argv) {
  const parsed = parseCancelledCreateArgs(argv);
  if (parsed.error) {
    process.stderr.write(`${parsed.error}\n`);
    return 2;
  }
  const result = findCancelledCreate(parsed.opts, process.env);
  process.stderr.write(`${result.line}\n`);
  if (result.warning) process.stderr.write(`${result.warning}\n`);
  if (parsed.opts.summary) {
    const alert = result.warning ? `> [!WARNING]\n> ${result.warning}\n\n` : '';
    appendFileSync(parsed.opts.summary, `${result.line}\n\n${alert}`);
  }
  if (result.yes) process.stdout.write('yes\n');
  return 0;
}

const PIPELINE_PERMISSIONS = Object.freeze(['actions', 'contents', 'pull-requests']);

/**
 * Which jobs that call the pipeline withhold a permission its own jobs read with.
 * A job's `permissions` replaces the workflow's; neither stated means the
 * repository's default, which is reported as `stated: false`.
 * @param {{ path: string, parsed: any }[]} workflows `parsed` is undefined for a file that did not parse
 * @returns {{ unreadable: string[], callers: number, gaps: { path: string, job: string, missing: string[], stated: boolean }[] }}
 */
export function permissionGaps(workflows) {
  const unreadable = [];
  const gaps = [];
  let callers = 0;
  const grants = (block, name) => {
    if (block === 'read-all' || block === 'write-all') return true;
    if (block === null || typeof block !== 'object') return false;
    return block[name] === 'read' || block[name] === 'write';
  };
  for (const { path, parsed } of workflows) {
    if (parsed === undefined) {
      unreadable.push(path);
      continue;
    }
    const jobs = parsed && typeof parsed === 'object' ? parsed.jobs : undefined;
    if (!jobs || typeof jobs !== 'object') continue;
    for (const [job, body] of Object.entries(jobs)) {
      const uses = body?.uses;
      if (typeof uses !== 'string' || !/\/(tropis|project)-pipeline\.yml$/.test(uses)) continue;
      callers += 1;
      const stated = body !== null && Object.hasOwn(body, 'permissions') ? true : Object.hasOwn(parsed, 'permissions');
      const block = Object.hasOwn(body, 'permissions') ? body.permissions : parsed.permissions;
      const missing = PIPELINE_PERMISSIONS.filter((name) => !grants(block, name));
      if (missing.length > 0) gaps.push({ path, job, missing, stated });
    }
  }
  return { unreadable, callers, gaps };
}

/** `pipeline.mjs permissions`: says which workflow that calls the pipeline withholds a permission it reads with. */
async function permissionsCommand(root, args) {
  if (args.length > 0) {
    process.stderr.write('permissions: takes no arguments\n');
    return 2;
  }
  const directory = join(root, '.github', 'workflows');
  const files = existsSync(directory)
    ? readdirSync(directory).filter((name) => /\.ya?ml$/.test(name)).sort()
    : [];
  return permissionsReport(files.map((name) => ({ path: `.github/workflows/${name}`, text: readFileSync(join(directory, name), 'utf8') })));
}

async function permissionsReport(files) {
  const { default: YAML } = await import('./load-yaml.mjs');
  const workflows = files.map(({ path, text }) => {
    try {
      return { path, parsed: YAML.parse(text) };
    } catch {
      return { path, parsed: undefined };
    }
  });
  const { unreadable, callers, gaps } = permissionGaps(workflows);
  for (const path of unreadable) process.stdout.write(`permissions: ${path} is not valid YAML, so it was not read\n`);
  for (const gap of gaps) {
    const none = gap.stated
      ? ''
      : " It states no permissions, so its token has the repository's default, which in a private repository set to read-only lacks actions: read.";
    process.stdout.write(`permissions: ${gap.path}, job ${gap.job}, does not grant ${gap.missing.join(', ')}.${none}\n`
      + 'Add to that job, with every other permission its stage and deploy scripts need (a job that lists permissions has only those):\n'
      + '    permissions:\n      actions: read\n      contents: read\n      pull-requests: read\n');
  }
  if (gaps.length > 0) return 1;
  process.stdout.write(callers === 0
    ? 'permissions: no workflow in .github/workflows calls the pipeline\n'
    : 'permissions: every workflow that calls the pipeline grants what it reads\n');
  return 0;
}

/** Commands for a host that has no wiring file, each with when to run it. */
function commandList() {
  const lines = [
    '# Always. Prints whether each stage runs, is empty, or is skipped. --passed "$PASSED" when the next command printed a commit.',
    'node .tropis/scripts/pipeline.mjs plan --base "$BASE" --head "$HEAD" --event "$EVENT"',
    '# On a push to a pull request, or to the main branch. Prints a commit whose code passed, or nothing.',
    'node .tropis/scripts/pipeline.mjs passed --branch "$HEAD_REF" --repository "$HEAD_REPO" --summary "$SUMMARY"',
    'node .tropis/scripts/pipeline.mjs passed --merged "$COMMIT" --summary "$SUMMARY"',
    '# After taking a release, on GitHub. Says which workflow calling the pipeline withholds a permission it needs.',
    'node .tropis/scripts/pipeline.mjs permissions',
    '# In each job that runs a stage, before it, where the host keeps files between jobs. Prints key= and paths for the host\'s cache; on an exact hit, set TROPIS_PACKAGES_READY=true for the steps after it.',
    'node .tropis/scripts/pipeline.mjs keep',
    '# When the plan says framework=run, before the framework stage.',
    'npm --prefix .tropis ci',
    '# When the plan says framework=run. It says skipped only on a push whose files passed.',
    'node .tropis/scripts/pipeline.mjs run framework',
  ];
  for (const stage of STAGES) {
    if (stage === 'framework' || stage === 'deploy') continue;
    lines.push(`# When the plan says ${stage}=run.`, `node .tropis/scripts/pipeline.mjs run ${stage}`);
  }
  lines.push(
    '# After the five stages. Reads the plan on stdin, one result per stage, and whether the slot is filled.',
    'node .tropis/scripts/pipeline.mjs gate --plan - --event "$EVENT" --branch "$SLOT" '
      + 'framework="$FRAMEWORK" sanity="$SANITY" unit="$UNIT" '
      + 'integration="$INTEGRATION" end-to-end="$END_TO_END" end-to-end-deployed="$END_TO_END_DEPLOYED"',
    '# When the gate prints deploy=run on a push. That deploys the shared environment.',
    'node .tropis/scripts/pipeline.mjs run deploy',
    '# When the plan says create=run: a pull request that is not prose opens or reopens, or a push first gives it other changes. It labels the pull request tropis-environment first.',
    'node .tropis/scripts/pipeline.mjs branch create "$BRANCH" --if-open "$NUMBER"',
    '# On a pull request whose plan says end-to-end-on=environment, in one job holding the environment: deploy, then test.',
    'node .tropis/scripts/pipeline.mjs branch deploy "$BRANCH"',
    'node .tropis/scripts/pipeline.mjs run end-to-end --branch "$BRANCH"',
    '# By hand, to run one end-to-end test on a pull request\'s environment: deploys only when it is missing or not on this commit, then runs one file.',
    'node .tropis/scripts/pipeline.mjs branch ready "$BRANCH" --summary "$SUMMARY"',
    'node .tropis/scripts/pipeline.mjs run end-to-end --branch "$BRANCH" --file "$FILE" --titles "$TITLES"',
    '# When the gate prints deploy=run for a pull request.',
    'node .tropis/scripts/pipeline.mjs branch deploy "$BRANCH"',
    '# When a pull request labelled tropis-environment closes, the plan says branch=filled and it does not say prose=yes.',
    'node .tropis/scripts/pipeline.mjs branch remove "$BRANCH"',
    '# On a push to the main branch, daily and by hand. Removes the environments pipeline/branch/list.sh prints whose pull request closed without a run.',
    'node .tropis/scripts/pipeline.mjs branch sweep',
    '# Deploy to staging. Started by hand for one commit on the main branch, never on a push.',
    '# Every stage first, as on a push with nothing skipped; then:',
    'node .tropis/scripts/pipeline.mjs staging deploy',
    '# Promote to production: the project\'s own pipeline runs this before it tags <commit>.',
    'node .tropis/scripts/pipeline.mjs promote check "$COMMIT" --staged "$STAGED" --allow <notes file> --allow <each version file>',
  );
  return `${lines.join('\n')}\n`;
}

function writePlan(outcome) {
  if (outcome.error) {
    process.stderr.write(`${outcome.error}\n`);
    process.exitCode = 1;
    return;
  }
  if (outcome.reason) process.stderr.write(`${outcome.reason}\n`);
  if (outcome.note) process.stderr.write(`${outcome.note}\n`);
  const lines = STAGES.map((stage) => `${stage}=${outcome.stages[stage]}`);
  if (outcome.endToEndOn) lines.push(`end-to-end-on=${outcome.endToEndOn}`);
  if (outcome.prose !== undefined) lines.push(`prose=${outcome.prose ? 'yes' : 'no'}`);
  if (outcome.create) lines.push(`create=${outcome.create}`);
  if (outcome.prose === true && outcome.branch === 'filled') {
    process.stderr.write('plan: only prose and framework files in this pull request, so no environment is created or removed\n');
  }
  if (outcome.passed) lines.push(`passed=${outcome.passed}`);
  if (outcome.branch) lines.push(`branch=${outcome.branch}`);
  process.stdout.write(`${lines.join('\n')}\n`);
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
  const [command, ...args] = process.argv.slice(2);
  if (command === 'stages') {
    process.stdout.write(`${STAGES.join('\n')}\n`);
  } else if (command === 'plan') {
    if (args[0] === '--closed') {
      const withRevisions = args.length === 5 && args[1] === '--base' && args[3] === '--head'
        && args[2] !== '' && args[4] !== '';
      if (args.length !== 1 && !withRevisions) {
        process.stderr.write('plan: --closed takes --base and --head together, and nothing else\n');
        process.exitCode = 2;
      } else {
        const root = projectRoot();
        if (!root) {
          process.stderr.write('pipeline: not a git repository\n');
          process.exitCode = 1;
        } else {
          process.exitCode = closedPlan(root, withRevisions ? { base: args[2], head: args[4] } : undefined);
        }
      }
    } else {
      const parsed = parsePlanArgs(args);
      if (parsed.error) {
        process.stderr.write(`${parsed.error}\n`);
        process.exitCode = 2;
      } else {
        const root = projectRoot();
        if (!root) {
          process.stderr.write('pipeline: not a git repository\n');
          process.exitCode = 1;
        } else {
          const slot = branchSlot(root);
          if (slot.error) {
            process.stderr.write(`${slot.error}\n`);
            process.exitCode = 1;
          } else {
            const { action, before, 'cancelled-create': cancelledCreate = false, ...planOpts } = parsed.opts;
            const { event } = planOpts;
            const outcome = planStages(root, planOpts);
            outcome.branch = slot.slot;
            if (event !== undefined && outcome.stages) {
              outcome.endToEndOn = endToEndOn({ stages: outcome.stages, branch: slot.slot, event });
            }
            if (action !== undefined && outcome.stages) {
              const revisions = { base: planOpts.base, head: planOpts.head ?? 'HEAD' };
              const prose = pullRequestProse(root, revisions);
              const headBefore = action === 'ready_for_review' ? planOpts.passed : before;
              const proseBefore = headBefore === undefined ? null
                : pullRequestProse(root, { base: revisions.base, head: headBefore });
              outcome.prose = prose === true;
              outcome.create = createDecision({
                branch: slot.slot, action, prose, proseBefore, cancelledCreate,
              });
            }
            writePlan(outcome);
          }
        }
      }
    }
  } else if (command === 'run') {
    const found = projectRoot();
    if (!found) {
      process.stderr.write('pipeline: not a git repository\n');
      process.exitCode = 1;
    } else {
      process.exitCode = runCommand(found, args[0], args.slice(1));
    }
  } else if (command === 'gate') {
    const parsed = parseGateArgs(args);
    if (parsed.error) {
      process.stderr.write(`${parsed.error}\n`);
      process.exitCode = 2;
    } else {
      process.exitCode = gateCommand(parsed);
    }
  } else if (command === 'branch') {
    const root = projectRoot();
    if (!root) {
      process.stderr.write('pipeline: not a git repository\n');
      process.exitCode = 1;
    } else {
      process.exitCode = branchCommand(root, args[0], args[1], args.slice(2));
    }
  } else if (command === 'environment') {
    const root = projectRoot();
    if (!root) {
      process.stderr.write('pipeline: not a git repository\n');
      process.exitCode = 1;
    } else {
      process.exitCode = environmentCommand(root, args);
    }
  } else if (command === 'host') {
    const parsed = parseHostArgs(args);
    if (parsed.error) {
      process.stderr.write(`${parsed.error}\n`);
      process.exitCode = 2;
    } else if (process.env.GITHUB_ACTIONS !== 'true') {
      process.stdout.write(`${HOST_OUTSIDE_ACTIONS}\n`);
    } else {
      const root = projectRoot();
      if (!root) {
        process.stderr.write('pipeline: not a git repository\n');
        process.exitCode = 1;
      } else {
        process.exitCode = hostCommand(root, parsed);
      }
    }
  } else if (command === 'passed') {
    process.exitCode = passedCommand(args);
  } else if (command === 'cancelled-create') {
    process.exitCode = cancelledCreateCommand(args);
  } else if (command === 'permissions') {
    const root = args.length > 0 ? '' : projectRoot();
    if (root === null) {
      process.stderr.write('pipeline: not a git repository\n');
      process.exitCode = 1;
    } else {
      process.exitCode = await permissionsCommand(root, args);
    }
  } else if (command === 'keep') {
    const root = projectRoot();
    if (!root) {
      process.stderr.write('pipeline: not a git repository\n');
      process.exitCode = 1;
    } else {
      process.exitCode = keepCommand(root);
    }
  } else if (command === 'commands') {
    process.stdout.write(commandList());
  } else if (command === 'staging') {
    const root = projectRoot();
    if (!root) {
      process.stderr.write('pipeline: not a git repository\n');
      process.exitCode = 1;
    } else {
      process.exitCode = stagingCommand(root, args[0], args.slice(1));
    }
  } else if (command === 'promote') {
    const root = projectRoot();
    if (!root) {
      process.stderr.write('pipeline: not a git repository\n');
      process.exitCode = 1;
    } else {
      process.exitCode = promoteCommand(root, args);
    }
  } else {
    process.stderr.write('pipeline: unknown command\n');
    process.exitCode = 2;
  }
}
