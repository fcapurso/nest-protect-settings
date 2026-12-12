// Shared machinery: no part of this file is project-owned.
/**
 * Prints a stage's coverage per file, as Markdown, from the report its test tool left
 * (framework/DECISIONS.md, FW-084). The pipeline appends it to the run's summary page;
 * after a local run it prints the same table.
 *
 *   node .tropis/scripts/coverage-summary.mjs <stage>
 *
 * Reads only `coverage/<stage>/lcov.info` at the repository root, and transcribes each
 * record's own `LF`/`LH` and `BRF`/`BRH`: it counts no `DA` or `BRDA` line and sums
 * nothing, so what it prints is what the tool reported. Least covered files first, at
 * most 100 rows.
 *
 * Exits 0, printing nothing when the stage left no report; 2 with a usage line on stderr
 * when the argument is not one stage of CODE_LEVELS.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CODE_LEVELS } from './coverage.js';

const USAGE = `coverage-summary: usage: node .tropis/scripts/coverage-summary.mjs <stage>, a stage of ${CODE_LEVELS.join(', ')}`;
const MAX_ROWS = 100;

/** The repository root: git's answer from the current directory, else two folders above this script. */
function repositoryRoot() {
  const r = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  const top = r.status === 0 ? r.stdout.trim() : '';
  return top || resolve(dirname(fileURLToPath(import.meta.url)), '../..');
}

const number = (line, key) => {
  const value = Number(line.slice(key.length + 1));
  return Number.isFinite(value) ? value : 0;
};

/** Records from `SF:` to `end_of_record`, each with only the figures it states. */
function readRecords(text) {
  const records = [];
  let record = null;
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trim();
    if (line.startsWith('SF:')) {
      record = { path: line.slice(3) };
      records.push(record);
    } else if (line === 'end_of_record') {
      record = null;
    } else if (record) {
      for (const key of ['LF', 'LH', 'BRF', 'BRH']) {
        if (line.startsWith(`${key}:`)) record[key] = number(line, key);
      }
    }
  }
  return records;
}

/** When every path is absolute, strips the longest run of whole directories they share. */
function shownPaths(paths) {
  const slashed = paths.map((p) => p.replace(/\\/g, '/'));
  const absolute = (p) => p.startsWith('/') || /^[A-Za-z]:\//.test(p);
  if (slashed.length === 0 || !slashed.every(absolute)) return slashed;
  const dirs = slashed.map((p) => p.split('/').slice(0, -1));
  let shared = dirs[0].length;
  for (const d of dirs) {
    let i = 0;
    while (i < shared && i < d.length && d[i] === dirs[0][i]) i += 1;
    shared = i;
  }
  return slashed.map((p) => p.split('/').slice(shared).join('/'));
}

/** hit/found as a share, or null when nothing was found. */
const share = (hit, found) => (found !== undefined && found > 0 ? (hit ?? 0) / found : null);
const cell = (hit, found) => (share(hit, found) === null ? '—' : `${hit ?? 0} of ${found} (${((hit ?? 0) / found * 100).toFixed(1)}%)`);
const byShare = (a, b) => (a === null ? (b === null ? 0 : 1) : (b === null ? -1 : a - b));

function summary(stage, text) {
  const records = readRecords(text);
  const shown = shownPaths(records.map((r) => r.path));
  const rows = records.map((r, i) => ({
    path: shown[i],
    lines: share(r.LH, r.LF),
    branches: share(r.BRH, r.BRF),
    cells: [cell(r.LH, r.LF), cell(r.BRH, r.BRF)],
  }));
  rows.sort((a, b) => byShare(a.lines, b.lines) || byShare(a.branches, b.branches) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const out = [
    `### Coverage — ${stage}`,
    '',
    `The test tool's own report, per file, as it wrote it. The full report, with the tool's HTML pages where it wrote them, is this run's artifact \`tropis-coverage-${stage}\`; after a local run it is in \`coverage/${stage}/\`.`,
    '',
  ];
  if (rows.length === 0) {
    out.push('The report lists no files.');
    return `${out.join('\n')}\n`;
  }
  out.push('| File | Lines | Branches |', '|---|---|---|');
  for (const row of rows.slice(0, MAX_ROWS)) {
    out.push(`| ${row.path.replace(/\|/g, '\\|')} | ${row.cells[0]} | ${row.cells[1]} |`);
  }
  if (rows.length > MAX_ROWS) out.push('', `…and ${rows.length - MAX_ROWS} more files, in the full report.`);
  return `${out.join('\n')}\n`;
}

const args = process.argv.slice(2);
if (args.length !== 1 || !CODE_LEVELS.includes(args[0])) {
  process.stderr.write(`${USAGE}\n`);
  process.exit(2);
}
const report = join(repositoryRoot(), 'coverage', args[0], 'lcov.info');
if (existsSync(report)) process.stdout.write(summary(args[0], readFileSync(report, 'utf8')));
