// Shared machinery: no part of this file is project-owned.
/**
 * Fetches a framework release into a temporary clone, and removes one.
 *
 * Installed at `.tropis/scripts/update.mjs`. The project root is two levels up.
 * The slash command does the talking; this prints one JSON object or an
 * `update:` line.
 *
 *   node .tropis/scripts/update.mjs fetch [vX.Y.Z] [--source <git url or path>] [--held vX.Y.Z]
 *   node .tropis/scripts/update.mjs discard <clone>
 *
 * Exit 2 means there is no source to fetch from: none recorded, or the recorded one is a
 * local folder that no longer exists. Exit 3 means the record holds no usable version and
 * `--held` was not given; the slash command asks the developer and runs it again with it.
 *
 * `versionBreaks` is the same rule as `breaking` in `take-version.mjs`. That file
 * is not installed into projects, so the rule is copied here. `guards/update.test.js`
 * asserts the two agree.
 */
import { spawnSync } from 'node:child_process';
import {
  existsSync, mkdtempSync, readFileSync, realpathSync, rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const NO_SOURCE = 'update: no source recorded. Run again with --source <where Tropis comes from>.\n';

function fail(message, code = 1) {
  process.stderr.write(`update: ${message}\n`);
  process.exit(code);
}

/**
 * Same shape as `parseVersion` in `take-version.mjs`: a suffix sorts after the
 * numbers and before the next release.
 * @returns {number[] | null}
 */
export function parseVersion(version) {
  if (typeof version !== 'string') return null;
  const m = /^v(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3]), version.length > m[0].length ? 1 : 0];
}

function newer(target, held) {
  for (let i = 0; i < 4; i += 1) {
    if (target[i] !== held[i]) return target[i] > held[i];
  }
  return false;
}

/**
 * Whether `target` is a breaking release for a project holding `held`.
 * Below 1.0 a higher middle number; from 1.0 a higher first number.
 * @param {string} target
 * @param {string} held
 */
export function versionBreaks(target, held) {
  const targetParts = parseVersion(target);
  const heldParts = parseVersion(held);
  if (!targetParts || !heldParts) return false;
  return heldParts[0] === 0
    ? targetParts[0] > 0 || targetParts[1] > heldParts[1]
    : targetParts[0] > heldParts[0];
}

/** A `###` heading that names steps to do by hand, however it is worded. */
const BY_HAND = /^### .*\bby hand\b/i;
/** A paragraph that starts like a numbered step: `**<n>. `. */
const STEP = /^\*\*\d+\. /;

function byVersion(a, b) {
  if (a === b) return 0;
  return newer(parseVersion(a), parseVersion(b)) ? 1 : -1;
}

function paragraphs(lines) {
  return lines.join('\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
}

/** A line that opens or closes a fenced code block. */
const FENCE = /^\s*(```|~~~)/;

/**
 * The steps in one by-hand subsection, each whole: from a line that starts like a
 * numbered step, after a blank line and outside a fenced code block, up to the next such
 * line or the end of the subsection — lists, code and closing paragraphs included, as
 * the notes wrote them. Text before the first step belongs to no step.
 * @param {string[]} lines
 * @returns {string[]}
 */
function stepsIn(lines) {
  const steps = [];
  let current = null;
  let fenced = false;
  let afterBlank = true;
  for (const line of lines) {
    if (!fenced && afterBlank && STEP.test(line)) {
      current = [];
      steps.push(current);
    }
    if (FENCE.test(line)) fenced = !fenced;
    afterBlank = line.trim() === '';
    if (current) current.push(line);
  }
  return steps.map((step) => step.join('\n').trim());
}

/**
 * What the release notes ask a project to do by hand, from each `## [x.y.z] — date`
 * section with held < x.y.z ≤ target, in version order. Steps are read from every
 * `###` subsection whose heading names steps to do by hand ("After updating: what to do
 * by hand" and "What to do by hand" alike). A step starts at a line that starts `**<n>. `
 * after a blank line, outside a fenced code block, and runs whole to the next step or
 * the end of its subsection, lists and code included; it is optional when that lead
 * starts `**<n>. Optional:`.
 * `unread` lists each version whose notes ask for something by hand that no step was
 * read from: a by-hand subsection with no step in it, or a paragraph shaped as a step
 * under any other heading.
 * @param {string} text
 * @param {string} held
 * @param {string} target
 * @returns {{ steps: { version: string, optional: boolean, text: string }[], unread: string[] }}
 */
export function releaseSteps(text, held, target) {
  const heldParts = parseVersion(held);
  const targetParts = parseVersion(target);
  const sections = [];
  let section = null;
  for (const line of text.split('\n')) {
    const heading = /^## \[(\d+\.\d+\.\d+)\] — /.exec(line);
    if (heading) {
      section = { version: `v${heading[1]}`, lines: [] };
      sections.push(section);
      continue;
    }
    if (line.startsWith('## ')) {
      section = null;
      continue;
    }
    if (section) section.lines.push(line);
  }

  const steps = [];
  const unread = [];
  for (const item of sections) {
    const parts = parseVersion(item.version);
    if (!parts || !heldParts || !targetParts) continue;
    if (!newer(parts, heldParts) || newer(parts, targetParts)) continue;
    let inHand = false;
    let hasHand = false;
    const hand = [];
    const other = [];
    for (const line of item.lines) {
      if (line.startsWith('### ')) {
        inHand = BY_HAND.test(line);
        if (inHand) {
          hasHand = true;
          hand.push([]);
        }
        other.push('');
        continue;
      }
      if (inHand) hand[hand.length - 1].push(line);
      else other.push(line);
    }
    const read = hand.flatMap(stepsIn);
    for (const textOf of read) {
      steps.push({
        version: item.version,
        optional: /^\*\*\d+\. Optional:/.test(textOf),
        text: textOf,
      });
    }
    const stray = paragraphs(other).some((p) => STEP.test(p));
    if ((hasHand && read.length === 0) || stray) unread.push(item.version);
  }
  steps.sort((a, b) => byVersion(a.version, b.version));
  unread.sort(byVersion);
  return { steps, unread };
}

/** The steps alone, as `releaseSteps` reads them. */
export function stepsBetween(text, held, target) {
  return releaseSteps(text, held, target).steps;
}

function listTags(source) {
  const listed = spawnSync('git', ['ls-remote', '--tags', '--refs', source], { encoding: 'utf8' });
  if (listed.status !== 0) {
    fail(`could not list tags of ${source}.${listed.stderr ? `\n${listed.stderr.trim()}` : ''}`);
  }
  const tags = [];
  for (const line of listed.stdout.split('\n')) {
    const match = /\trefs\/tags\/(v\d+\.\d+\.\d+)$/.exec(line);
    if (match) tags.push(match[1]);
  }
  return tags;
}

function highest(tags) {
  let best = null;
  let bestParts = null;
  for (const tag of tags) {
    const parts = parseVersion(tag);
    if (!parts) continue;
    if (!bestParts || newer(parts, bestParts)) {
      best = tag;
      bestParts = parts;
    }
  }
  return best;
}

function cloneAt(source, tag) {
  const dir = mkdtempSync(join(tmpdir(), 'tropis-update-'));
  const cloned = spawnSync('git', ['clone', '-q', source, dir], { encoding: 'utf8' });
  if (cloned.status !== 0) {
    rmSync(dir, { recursive: true, force: true });
    fail(`could not clone ${source}.${cloned.stderr ? `\n${cloned.stderr.trim()}` : ''}`);
  }
  const checked = spawnSync('git', ['-C', dir, 'checkout', '-q', '--detach', tag], { encoding: 'utf8' });
  if (checked.status !== 0) {
    rmSync(dir, { recursive: true, force: true });
    fail(`could not check out ${tag}.${checked.stderr ? `\n${checked.stderr.trim()}` : ''}`);
  }
  return dir;
}

function readRecord() {
  const path = join(root, '.tropis', 'installed.json');
  if (!existsSync(path)) fail('no .tropis/installed.json.');
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    if (e instanceof SyntaxError) fail(`.tropis/installed.json is not valid JSON: ${e.message}`);
    throw e;
  }
}

/** A path rather than a url or an scp-like `host:path`; a Windows drive path is a path. */
function isLocalPath(source) {
  if (source.includes('://')) return false;
  if (/^[A-Za-z]:[\\/]/.test(source)) return true;
  return !/^[^/\\]+:/.test(source);
}

function parseFetch(argv) {
  let version = null;
  let source = null;
  let held = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--source') {
      source = argv[i + 1];
      i += 1;
      if (source === undefined) fail('--source needs a git url or path.');
    } else if (arg === '--held') {
      held = argv[i + 1];
      i += 1;
      if (held === undefined) fail('--held needs a version.');
      if (!parseVersion(held)) fail(`--held ${held} is not a version like vX.Y.Z.`);
    } else if (arg.startsWith('--')) fail(`unknown option ${arg}.`);
    else if (version === null) version = arg;
    else fail(`unexpected argument ${arg}.`);
  }
  return { version, source, held };
}

function fetchRelease(argv) {
  const { version, source: sourceFlag, held: heldFlag } = parseFetch(argv);
  const record = readRecord();
  const source = sourceFlag || (typeof record.source === 'string' ? record.source : '');
  if (!source) {
    process.stderr.write(NO_SOURCE);
    process.exit(2);
  }
  if (!sourceFlag && isLocalPath(source) && !existsSync(resolve(root, source))) {
    process.stderr.write(`update: the recorded source ${source} no longer exists. Run again with --source <where Tropis comes from>.\n`);
    process.exit(2);
  }
  const held = heldFlag || record.version;
  const heldParts = parseVersion(held);
  if (!heldParts) {
    process.stderr.write(`update: no version recorded (.tropis/installed.json says ${JSON.stringify(record.version)}). Run again with --held <the version this project holds, like vX.Y.Z>.\n`);
    process.exit(3);
  }

  const tags = listTags(source);
  let target;
  if (version) {
    if (!tags.includes(version)) fail(`${version} is not a release tag of ${source}.`);
    target = version;
  } else {
    target = highest(tags);
    if (!target) fail(`${source} has no release tags.`);
  }
  const targetParts = parseVersion(target);
  if (!targetParts || !newer(targetParts, heldParts)) {
    process.stdout.write(`${JSON.stringify({
      source, clone: null, held, target: null, breaking: false, steps: [], unread: [],
    })}\n`);
    return;
  }

  const clone = cloneAt(source, target);
  const notesPath = join(clone, 'RELEASES.md');
  const notes = existsSync(notesPath) ? readFileSync(notesPath, 'utf8') : '';
  const { steps, unread } = releaseSteps(notes, held, target);
  process.stdout.write(`${JSON.stringify({
    source,
    clone,
    held,
    target,
    breaking: versionBreaks(target, held),
    steps,
    unread,
  })}\n`);
}

/**
 * Removes a clone this script created. Refuses a path whose last component does
 * not start `tropis-update-`, and any path that is not inside the system temp
 * directory — including that directory itself.
 */
function discard(clone) {
  if (typeof clone !== 'string' || clone === '') fail('usage: update.mjs discard <clone>');
  if (!basename(clone).startsWith('tropis-update-')) fail(`refusing to remove ${clone}.`);
  let resolved;
  try {
    resolved = realpathSync(clone);
  } catch {
    fail(`refusing to remove ${clone}.`);
  }
  const temp = realpathSync(tmpdir());
  const inside = resolved.startsWith(temp + sep) || resolved.startsWith(`${temp}/`);
  if (!inside) fail(`refusing to remove ${clone}.`);
  rmSync(resolved, { recursive: true, force: true });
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
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'fetch') fetchRelease(rest);
  else if (command === 'discard') discard(rest[0]);
  else fail('usage: update.mjs fetch [vX.Y.Z] [--source <git url or path>] | update.mjs discard <clone>');
}
