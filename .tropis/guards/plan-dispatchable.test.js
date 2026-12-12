/**
 * Fails when a plan that claims to be dispatchable would be refused at dispatch.
 *
 * A `## Repositories` heading is the signal that a plan is meant to be dispatched.
 * Once it exists the table is a claim, and this checks the claim — until the plan's
 * handover report is written. An executed plan is history: its handover may quote the
 * worktree command it ran, and judging that would push a merged plan to be rewritten.
 *
 * A plan usually edits one repository, and sometimes another as well — the framework's,
 * in a flush. The plan format requires a plan to say which checkouts it may edit and how
 * each is isolated. Nothing checked it, so the first sign that a plan
 * forgot was an executor changing files nobody meant it to touch, or stalling between an
 * instruction and a file list that contradict each other.
 *
 * The rules come from scripts/plan-binding.js — the same module the dispatch command
 * and the isolation helper read — so this guard and the command cannot disagree about a
 * plan. The setup installs that module in `.tropis/scripts/`.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from '../scripts/load-yaml.mjs';
import {
  extractSection, validateDispatchable, missingProjections, fileStructurePaths,
  testMarkErrors, testMark, looksLikeTest, markedTests, testPatternsFrom,
} from '../scripts/plan-binding.js';

/** Blank out fenced code blocks, preserving line count: a plan may quote a heading. */
function stripFences(text) {
  let inFence = false;
  return text
    .split('\n')
    .map((line) => {
      if (/^\s*```/.test(line)) {
        inFence = !inFence;
        return '';
      }
      return inFence ? '' : line;
    })
    .join('\n');
}

const here = dirname(fileURLToPath(import.meta.url));
// Installed at .tropis/guards/, two levels below the project root.
const root = process.env.FRAMEWORK_ROOT ?? resolve(here, '../..');
const plansDir = resolve(root, 'docs/superpowers/plans');

/** Paths on the main branch, or null where git cannot say (no remote, an export). */
function pathsOnMain() {
  const r = spawnSync('git', ['ls-tree', '-r', '--name-only', 'origin/main'], { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? new Set(r.stdout.split('\n').filter(Boolean)) : null;
}

/** The plans a `building` item lists in its refs: from its claim to its handover a plan is held to its marks. */
function claimedPlans() {
  const file = resolve(root, 'feature-catalog.yaml');
  if (!existsSync(file)) return new Set();
  const items = YAML.parse(readFileSync(file, 'utf8')) ?? [];
  return new Set(
    (Array.isArray(items) ? items : [])
      .filter((item) => item?.status === 'building')
      .flatMap((item) => (Array.isArray(item.refs) ? item.refs : [])),
  );
}

function projectSettings() {
  try {
    return JSON.parse(readFileSync(resolve(root, '.tropis/project.json'), 'utf8'));
  } catch {
    return null;
  }
}

describe('a plan that claims to be dispatchable is dispatchable', () => {
  const claimed = claimedPlans();
  const onMain = claimed.size ? pathsOnMain() : null;
  const extra = testPatternsFrom(projectSettings());
  const plans = existsSync(plansDir)
    ? readdirSync(plansDir).filter((f) => f.endsWith('.md'))
    : [];

  it.each(plans.length ? plans : ['(no plans yet)'])('%s', (file) => {
    if (file === '(no plans yet)') return;
    const markdown = readFileSync(join(plansDir, file), 'utf8');
    // No Repositories heading means the plan is not claiming to be dispatchable.
    if (extractSection(markdown, 'Repositories') == null) return;
    // Once its handover is written the plan has run, and its table is history.
    if (/^## Handover report/m.test(stripFences(markdown))) return;
    const result = validateDispatchable(markdown);
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    // Held to its test marks from its claim to its handover; an abandoned or unclaimed
    // plan is not about to run.
    if (claimed.has(`docs/superpowers/plans/${file}`)) {
      expect(testMarkErrors(markdown, { onMain, extra })).toEqual([]);
    }
    // A plan still waiting to run must also list the projection of every rule file it
    // lists, in a project that projects them.
    if (existsSync(resolve(root, '.cursor/rules'))) {
      const shipped = [resolve(root, '.tropis/rules'), resolve(root, 'rules')]
        .filter((d) => existsSync(d))
        .flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, '')));
      const unpaired = missingProjections(markdown, shipped).map(({ source, projection }) => `${source} → ${projection}`);
      expect(unpaired).toEqual([]);
    }
  });
});

describe('what a plan must list beside a rule source', () => {
  const table = (...paths) => `## File Structure\n\n| File | Change |\n|---|---|\n${paths.map((p) => `| \`${p}\` | x |`).join('\n')}\n`;
  const missing = (md, shipped) => missingProjections(md, shipped).map((m) => m.projection);

  it('reads every file in a row, so a rule source second in the row still asks for its projection', () => {
    const row = (...paths) => `## File Structure\n\n| File | Change |\n|---|---|\n| ${paths.map((p) => `\`${p}\``).join(', ')} | x |\n`;
    expect(missing(row('docs/x.md', '.claude/rules/tests.md'))).toEqual(['.cursor/rules/tests.mdc']);
    expect(missing(row('.claude/rules/tests.md', '.cursor/rules/tests.mdc'))).toEqual([]);
  });

  it("asks for a project's own rule's Cursor file", () => {
    expect(missing(table('.claude/rules/app.md'))).toEqual(['.cursor/rules/app.mdc']);
    expect(missing(table('.claude/rules/app.md', '.cursor/rules/app.mdc'))).toEqual([]);
  });

  it("asks for both generated files of a shipped rule when its additions file is listed", () => {
    const both = ['.claude/rules/tests.md', '.cursor/rules/tests.mdc'];
    expect(missing(table('.claude/rule-additions/tests.md'))).toEqual(both);
    expect(missing(table('.claude/rule-additions/tests.md', ...both))).toEqual([]);
  });

  it('asks for both generated files of a shipped text in .tropis/rules/', () => {
    const both = ['.claude/rules/tests.md', '.cursor/rules/tests.mdc'];
    expect(missing(table('.tropis/rules/tests.md'))).toEqual(both);
    expect(missing(table('.tropis/rules/tests.md', ...both))).toEqual([]);
  });

  it('asks nothing for a file under a top-level rules/ folder, which nothing generates from', () => {
    expect(missing(table('rules/tests.md'))).toEqual([]);
  });

  it("asks for every shipped rule's two files when the areas file is listed", () => {
    expect(missing(table('.claude/rule-areas.json'), ['catalogs', 'tests'])).toEqual([
      '.claude/rules/catalogs.md', '.cursor/rules/catalogs.mdc',
      '.claude/rules/tests.md', '.cursor/rules/tests.mdc',
    ]);
  });
});

describe("the planning rule's example Repositories table", () => {
  it('is accepted by the dispatch script', () => {
    const rule = readFileSync(resolve(here, '../rules/planning.md'), 'utf8');
    const lines = rule.split('\n');
    const start = lines.findIndex((l) => /^\|\s*Checkout\s*\|\s*Role\s*\|\s*Isolation\s*\|/.test(l));
    expect(start).toBeGreaterThan(-1);
    const table = [];
    for (let i = start; i < lines.length && lines[i].trim().startsWith('|'); i++) table.push(lines[i]);
    const plan = [
      '## Delivers', 'None.',
      '## Repositories', table.join('\n'),
      '## Global Constraints', 'None.',
      '## Traps', 'None.',
    ].join('\n\n');
    expect(validateDispatchable(plan).errors).toEqual([]);
  });
});

describe('test marks in a File Structure table', () => {
  const rows = (...cells) => `## File Structure\n\n| File | Change |\n|---|---|\n${cells.map(([f, c]) => `| ${f} | ${c} |`).join('\n')}\n`;
  const t = '`guards/x.test.js`';
  const main = new Set(['guards/x.test.js', 'src/app.js', 'e2e/login.ts']);
  const errors = (md, opts = {}) => testMarkErrors(md, { onMain: main, ...opts });

  it('refuses an unmarked existing test, naming it, and accepts it once marked adapts', () => {
    const out = errors(rows([t, 'a case added']));
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('`guards/x.test.js`');
    expect(out[0]).toContain('**adapts**');
    expect(errors(rows([t, '**adapts** — a case added']))).toEqual([]);
  });

  it('asks nothing of a test that is not on the main branch yet', () => {
    expect(errors(rows(['`guards/new.test.js`', 'new']))).toEqual([]);
  });

  it('skips the unmarked check where the main branch cannot be read', () => {
    expect(testMarkErrors(rows([t, 'a case added']), { onMain: null })).toEqual([]);
  });

  it('asks nothing of an unmarked path that is not a test', () => {
    expect(errors(rows(['`src/app.js`', 'edited']))).toEqual([]);
  });

  it("holds a path matching only the project's pattern when it is passed in", () => {
    const md = rows(['`e2e/login.ts`', 'edited']);
    expect(errors(md)).toEqual([]);
    expect(errors(md, { extra: ['e2e/**'] })).toHaveLength(1);
  });

  it('matches each default pattern and nothing near them', () => {
    for (const p of ['a/__tests__/b.js', 'test/x.sh', 'pkg/tests/y.py', 'a/b.test.ts', 'c.spec.js', 'd_test.go', 'test_e.py']) {
      expect(looksLikeTest(p)).toBe(true);
    }
    for (const p of ['src/contest.js', 'docs/testing.md']) expect(looksLikeTest(p)).toBe(false);
  });

  it('holds a changes row to both labels', () => {
    const both = errors(rows([t, '**changes** — the check moved']));
    expect(both).toHaveLength(2);
    expect(both[0]).toContain('does not say what stops holding');
    expect(both[1]).toContain('names no criterion or decision');
    const one = errors(rows([t, '**changes** — stops holding: a plan with no Delivers is refused']));
    expect(one).toHaveLength(1);
    expect(one[0]).toContain('names no criterion or decision');
  });

  it('accepts a criterion, a decision number or a decision id as the reason', () => {
    for (const ref of ['criterion 2', 'decision 3', 'FW-012']) {
      expect(errors(rows([t, `**changes** — stops holding: the old thing; allowed by: ${ref}`]))).toEqual([]);
    }
    expect(errors(rows([t, '**changes** — stops holding: the old thing; allowed by: the developer']))).toHaveLength(1);
  });

  it('holds a deletes row to the same', () => {
    expect(errors(rows([t, '**deletes** — gone'])).length).toBe(2);
    expect(errors(rows([t, '**deletes** — stops holding: the old thing; allowed by: criterion 1']))).toEqual([]);
  });

  it('does not read a mark into a plain word, and checks the reasons without the main branch', () => {
    expect(testMark('changes the check')).toBeNull();
    expect(testMark('**Adapts** — x')).toBe('adapts');
    expect(testMarkErrors(rows([t, '**changes** — x']), { onMain: null })).toHaveLength(2);
  });

  it('lists the marked tests, and reads every path of a row', () => {
    const md = rows([`${t}, \`src/app.js\``, '**adapts** — x'], ['`other.test.js`', 'unmarked']);
    expect(markedTests(md)).toEqual([{ path: 'guards/x.test.js', mark: 'adapts' }]);
    expect(fileStructurePaths(md)).toEqual(['guards/x.test.js', 'src/app.js', 'other.test.js']);
  });
});
