// Shared machinery: no part of this file is project-owned.
/**
 * Install the git hooks that keep the backlog board's page current. Runs as the
 * framework package's `prepare` script, so every `npm --prefix .tropis install` and
 * `ci` calls it, with `.tropis/` as the working directory.
 *
 * Writes pre-commit, which rebuilds docs/backlog-board/BOARD.md and stages it, so the
 * commit that changes the backlog carries the board; and post-commit, post-merge,
 * post-checkout and post-rewrite, each a one-line rebuild of the page alone, which is
 * never committed, so no hook after a git operation changes a tracked file. A hook file
 * that does not carry the marker is the project's and is left alone; so is everything
 * when core.hooksPath is set. In both cases the line to add by hand is printed. Writes nothing unless the
 * project's folder is the top of its own git repository, so an install inside a
 * repository the project merely sits in cannot touch that repository's hooks.
 *
 * Always exits 0: a failed board must never fail an install of the framework package.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const MARKER = 'tropis-backlog-board';
const PAGE_HOOKS = ['post-commit', 'post-merge', 'post-checkout', 'post-rewrite'];
const FILE_HOOKS = ['pre-commit'];

const PAGE_HOOK = `#!/bin/sh
# ${MARKER}: written by .tropis/scripts/install-board-hooks.mjs at each npm --prefix .tropis install.
# Rebuilds the backlog board's page, docs/backlog-board/index.html, from the backlog as checked out. Never fails or prints.
[ -d .tropis/node_modules ] || exit 0
node .tropis/scripts/build-backlog-board.mjs --page-only >/dev/null 2>&1
exit 0
`;

const FILE_HOOK = `#!/bin/sh
# ${MARKER}: written by .tropis/scripts/install-board-hooks.mjs at each npm --prefix .tropis install.
# Rebuilds docs/backlog-board/BOARD.md from the working tree and stages it, so the commit carries it. Never fails or prints.
[ -d .tropis/node_modules ] || exit 0
node .tropis/scripts/build-backlog-board.mjs --file-only >/dev/null 2>&1 || exit 0
git add docs/backlog-board/BOARD.md >/dev/null 2>&1
exit 0
`;

const PAGE_LINE =
  '  [ -d .tropis/node_modules ] && node .tropis/scripts/build-backlog-board.mjs --page-only >/dev/null 2>&1 || true';
const FILE_LINE =
  '  [ -d .tropis/node_modules ] && node .tropis/scripts/build-backlog-board.mjs --file-only >/dev/null 2>&1 && git add docs/backlog-board/BOARD.md >/dev/null 2>&1 || true';

/** Each hook kind: its names, its text, and the line a hook of the project's own adds. */
const KINDS = [
  { names: FILE_HOOKS, text: FILE_HOOK, line: FILE_LINE },
  { names: PAGE_HOOKS, text: PAGE_HOOK, line: PAGE_LINE },
];

function git(...args) {
  const run = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return run.status === 0 ? run.stdout.trim() : null;
}

function buildOnce() {
  spawnSync('node', [resolve(here, 'build-backlog-board.mjs')], { cwd: root, stdio: 'ignore' });
}

function install() {
  const top = git('rev-parse', '--show-toplevel');
  if (top === null || realpathSync(top) !== realpathSync(root)) {
    console.log(
      "Backlog board: no git hooks written, because this project's folder is not the top of a git repository. npm --prefix .tropis run board rebuilds the page.",
    );
    return;
  }

  const hooksPath = git('config', '--get', 'core.hooksPath');
  if (hooksPath) {
    console.log(
      'Backlog board: core.hooksPath is set, so no git hook was written. To rebuild docs/backlog-board/BOARD.md and stage it at each commit, add this line to the pre-commit hook there:',
    );
    console.log(FILE_LINE);
    console.log('And to rebuild the page at each commit, merge, checkout and rebase, add this line to the post-commit, post-merge, post-checkout and post-rewrite hooks there:');
    console.log(PAGE_LINE);
    return;
  }

  const folder = resolve(root, git('rev-parse', '--git-path', 'hooks'));
  mkdirSync(folder, { recursive: true });
  let ours = 0;
  for (const kind of KINDS) {
    for (const name of kind.names) {
      const file = resolve(folder, name);
      const current = existsSync(file) ? readFileSync(file, 'utf8') : null;
      if (current === null || current.includes(MARKER)) {
        if (current !== kind.text) writeFileSync(file, kind.text);
        chmodSync(file, 0o755);
        ours += 1;
      } else {
        console.log(`Backlog board: left your ${name} hook as it is. To rebuild the board from it, add:`);
        console.log(kind.line);
      }
    }
  }
  if (ours > 0) console.log('Backlog board: rebuilds itself at each commit, merge, checkout and rebase.');
}

try {
  install();
} catch (error) {
  console.error(`Backlog board: ${error.message}`);
}
try {
  buildOnce();
} catch {
  // The page is a convenience; the install goes on without it.
}
process.exit(0);
