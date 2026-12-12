// Shared machinery: no part of this file is project-owned.
/**
 * Test coverage at each test level, as the published board shows it
 * (framework/DECISIONS.md, FW-082, amended by FW-084). Tropis measures nothing: the code
 * levels are the pipeline's stages that run tests, and count the criteria their tests'
 * tags name; the by-hand level is the verification log's passed entries. Line and branch
 * coverage is each stage's own test tool report, which the pipeline keeps and
 * coverage-summary.mjs summarises.
 *
 * A test names the acceptance criterion it covers with a comment of the form
 * `covers <level>: <backlog id>#<criterion number>`, several references separated by
 * commas, criterion numbers counting from 1 in the item's acceptanceCriteria. Text of that
 * form not followed by a reference is not a tag, so prose can show the form with
 * placeholders. The project's catalog guard refuses a tag that names nothing
 * (`tagProblems`).
 *
 * Pure functions, but for `scanTags`, which reads the tree without git: the self-check's
 * exports have no `.git`.
 */
import { lstatSync, openSync, readSync, closeSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { STAGES } from './pipeline.mjs';

/** The stages whose scripts run tests: every stage but framework and deploy. */
export const CODE_LEVELS = Object.freeze(STAGES.filter((s) => s !== 'framework' && s !== 'deploy'));
export const LEVELS = Object.freeze([...CODE_LEVELS, 'by-hand']);

export const levelName = (level) => (level === 'by-hand' ? 'by hand' : level);

const COUNTED = new Set(['building', 'shipped']);
const MAX_BYTES = 1024 * 1024;
const SNIFF_BYTES = 8000;

const criteriaOf = (item) => (Array.isArray(item?.acceptanceCriteria) ? item.acceptanceCriteria : []);
const itemsOf = (catalog) => (Array.isArray(catalog) ? catalog : []).filter((e) => e && typeof e === 'object');
const squash = (text) => String(text).replace(/\s+/g, ' ').trim();

const TAG = /\bcovers (sanity|unit|integration|end-to-end): /g;
const FIRST_REF = /^\s*([a-z0-9][a-z0-9-]*)#(\d+)/;
const NEXT_REF = /^\s*,\s*([a-z0-9][a-z0-9-]*)#(\d+)/;

/** Whether a file's first bytes hold a NUL, the mark of a file that is not text. */
function isBinary(path) {
  const fd = openSync(path, 'r');
  try {
    const buffer = Buffer.alloc(SNIFF_BYTES);
    const read = readSync(fd, buffer, 0, SNIFF_BYTES, 0);
    return buffer.subarray(0, read).includes(0);
  } finally {
    closeSync(fd);
  }
}

/**
 * Every tag under `root`, sorted by file then line. Skips folders starting with `.`,
 * `node_modules`, `docs` and `coverage` at the root, any folder below the root holding a
 * `feature-catalog.yaml` (another project), the root's own catalog, files over 1 MiB, and
 * files that are not text. Symbolic links are not followed.
 * @param {string} root
 * @returns {{ file: string, line: number, level: string, id: string, n: number }[]}
 */
export function scanTags(root) {
  const tags = [];
  const walk = (dir, rel) => {
    for (const dirent of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const name = dirent.name;
      const path = join(dir, name);
      const file = rel ? `${rel}/${name}` : name;
      if (dirent.isSymbolicLink()) continue;
      if (dirent.isDirectory()) {
        if (name.startsWith('.') || name === 'node_modules') continue;
        if (!rel && (name === 'docs' || name === 'coverage')) continue;
        if (existsSync(join(path, 'feature-catalog.yaml'))) continue;
        walk(path, file);
        continue;
      }
      if (!dirent.isFile()) continue;
      if (!rel && name === 'feature-catalog.yaml') continue;
      if (lstatSync(path).size > MAX_BYTES || isBinary(path)) continue;
      readFileSync(path, 'utf8').split('\n').forEach((text, i) => {
        for (const match of text.matchAll(TAG)) {
          let rest = text.slice(match.index + match[0].length);
          let ref = rest.match(FIRST_REF);
          while (ref) {
            tags.push({ file, line: i + 1, level: match[1], id: ref[1], n: Number(ref[2]) });
            rest = rest.slice(ref[0].length);
            ref = rest.match(NEXT_REF);
          }
        }
      });
    }
  };
  walk(root, '');
  return tags.sort((a, b) => (a.file === b.file ? a.line - b.line : (a.file < b.file ? -1 : 1)));
}

/**
 * One line per tag that names an id no catalog item has, or a criterion number outside
 * the item's criteria.
 * @returns {string[]}
 */
export function tagProblems(tags, catalog) {
  const byId = new Map(itemsOf(catalog).map((e) => [e.id, e]));
  const problems = [];
  for (const t of tags) {
    const item = byId.get(t.id);
    if (!item) {
      problems.push(`${t.file}:${t.line}: covers names ${t.id}, which is not a backlog item`);
      continue;
    }
    const k = criteriaOf(item).length;
    if (t.n < 1 || t.n > k) {
      problems.push(`${t.file}:${t.line}: covers names ${t.id}#${t.n}, but ${t.id} has ${k} acceptance criteria`);
    }
  }
  return problems;
}

/**
 * The criteria the verification log's passed entries close, as `<id>#<n>`. An entry is a
 * `### ` heading and the lines up to the next; it counts when its last Result line reads
 * pass. On its Closes lines a quoted criterion belongs to the nearest backticked catalog
 * id before it, and matches a criterion whose text is the same once whitespace is
 * collapsed. Fenced blocks, the log's template among them, are ignored.
 * @param {string} logText
 * @param {object[]} catalog
 * @returns {Set<string>}
 */
export function manualCovers(logText, catalog) {
  const byId = new Map(itemsOf(catalog).map((e) => [e.id, e]));
  const entries = [];
  let fenced = false;
  let entry = null;
  for (const line of String(logText ?? '').split(/\r?\n/)) {
    if (line.startsWith('```')) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    if (line.startsWith('### ')) {
      entry = [];
      entries.push(entry);
    } else if (entry) {
      entry.push(line);
    }
  }
  const covers = new Set();
  for (const lines of entries) {
    const results = lines.filter((l) => l.startsWith('- **Result:**'));
    const last = results[results.length - 1];
    if (!last || !last.slice('- **Result:**'.length).trim().startsWith('pass')) continue;
    for (const line of lines.filter((l) => l.startsWith('- **Closes:**'))) {
      let id = null;
      for (const token of line.matchAll(/`([^`]*)`|"([^"]*)"/g)) {
        if (token[1] !== undefined) {
          if (byId.has(token[1])) id = token[1];
          continue;
        }
        if (id === null) continue;
        const quote = squash(token[2]);
        const at = criteriaOf(byId.get(id)).findIndex((c) => squash(c) === quote);
        if (at >= 0) covers.add(`${id}#${at + 1}`);
      }
    }
  }
  return covers;
}

/**
 * The figures the publisher writes. Counted items are building and shipped ones with at
 * least one criterion, building first, each group in catalog order. Each level, code or
 * by hand, is the number of those criteria it covers.
 * @param {{ catalog: object[], tags: object[], manual: Set<string> }} input
 */
export function coverageFacts({ catalog, tags, manual }) {
  const counted = itemsOf(catalog).filter((e) => COUNTED.has(e.status) && criteriaOf(e).length > 0);
  const ordered = [...counted.filter((e) => e.status === 'building'), ...counted.filter((e) => e.status === 'shipped')];
  const tagged = new Set(tags.map((t) => `${t.level} ${t.id}#${t.n}`));
  const coversAt = (level, ref) => (level === 'by-hand' ? manual.has(ref) : tagged.has(`${level} ${ref}`));
  const items = ordered.map((e) => ({
    id: e.id,
    title: e.title,
    status: e.status,
    criteria: criteriaOf(e).map((text, i) => ({
      text,
      levels: LEVELS.filter((level) => coversAt(level, `${e.id}#${i + 1}`)),
    })),
  }));
  const all = items.flatMap((item) => item.criteria);
  const levels = {};
  for (const level of LEVELS) {
    levels[level] = { criteria: all.filter((c) => c.levels.includes(level)).length };
  }
  const covered = all.filter((c) => c.levels.length > 0).length;
  return { levels, criteria: all.length, covered, gaps: all.length - covered, items };
}
