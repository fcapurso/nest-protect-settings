// Level: unit
/**
 * docs/backlog-board/BOARD.md is the backlog board committed on the main branch
 * (framework/DECISIONS.md, FW-085). The pre-commit hook keeps it current, but a commit
 * made without the hook — another tool, --no-verify, core.hooksPath, a merge that took
 * one side of it — leaves it describing a backlog that is no longer there. This fails
 * while the file does not match a fresh build from what it is built from, and names
 * the command that rebuilds it.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOARD_FILE, boardInputs, boardMarkdown } from '../scripts/board-markdown.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = process.env.FRAMEWORK_ROOT ?? resolve(here, '../..');

/** Why the committed file is wrong, or null when it matches a fresh build. */
function problem() {
  const path = resolve(root, BOARD_FILE);
  if (!existsSync(path)) return `${BOARD_FILE} is missing: run npm --prefix .tropis run board and commit it.`;
  const actual = readFileSync(path, 'utf8');
  const expected = boardMarkdown(boardInputs(root));
  if (actual === expected) return null;
  const have = actual.split('\n');
  const want = expected.split('\n');
  let i = 0;
  while (i < have.length && i < want.length && have[i] === want[i]) i += 1;
  return [
    `${BOARD_FILE} does not match the backlog: run npm --prefix .tropis run board and commit it. A merge or rebase conflict in it is resolved the same way.`,
    `First difference, line ${i + 1}:`,
    `  committed: ${have[i] ?? '(end of file)'}`,
    `  built:     ${want[i] ?? '(end of file)'}`,
  ].join('\n');
}

describe('the committed backlog board', () => {
  // covers unit: board-is-a-markdown-file-on-main#3
  it('matches what the backlog, the bands, the verification log and the covers tags build', () => {
    const found = problem();
    if (found) throw new Error(found);
  });
});
