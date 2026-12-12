// Level: unit
/**
 * Fails on an automatic trigger of the project's own workflows that is not recorded in
 * .github/workflow-triggers.yaml, a record with no trigger, any workflow_run, and a push
 * or pull request trigger with no branch, path or tag filter outside the workflow that
 * calls the pipeline. A record lets the last two through only with an exception stating
 * why. Reads files: a job that starts a runner and exits at once is found only by
 * measuring, with .tropis/scripts/ci-minutes.mjs.
 *
 * Installed in every set-up project at .tropis/guards/. A project with no workflow of
 * its own that starts automatically has nothing to record.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectFindings } from '../scripts/workflow-triggers.js';

const here = dirname(fileURLToPath(import.meta.url));
// Installed at .tropis/guards/, two levels below the project root. Pointed at fixtures/
// by scripts/check-conformance.sh, so this guard can be seen to fail.
const root = process.env.FRAMEWORK_ROOT ?? resolve(here, '../..');

describe("the project's workflow triggers", () => {
  // covers unit: a-workflow-starts-only-when-it-may-have-work#2, a-workflow-starts-only-when-it-may-have-work#3
  it('are each recorded, filtered, and never chained after another run', () => {
    expect(projectFindings(root)).toEqual([]);
  });
});
