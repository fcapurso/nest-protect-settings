// Level: unit
/**
 * Fails when a plan file carries an unfilled record template.
 *
 * A missing section is visible; a template that looks filled is not. P0 merged with
 * its verification record reading "<paste the run URL>" three times, against a merge
 * criterion that explicitly required the URL recorded — and six plan files carried
 * unfilled templates for two days before anyone looked.
 *
 * A plan whose File Structure marks a test also owes its review record a Tests changed
 * section naming each one.
 *
 * This checks the placeholders are gone, not that the content is good. No test can
 * check whether a review was thorough; this checks it was written at all.
 *
 * On a pull request event the exemption for a plan executed on this branch is dropped,
 * so the pull request that delivers a plan without its record is the run that fails:
 * see scripts/review-records.js.
 */
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { onPullRequest, reviewRecordFindings } from '../scripts/review-records.js';

const here = dirname(fileURLToPath(import.meta.url));
// Installed at .tropis/guards/, two levels below the project root. Pointed at fixtures/
// by scripts/check-conformance.sh, so this guard can be seen to fail.
const root = process.env.FRAMEWORK_ROOT ?? resolve(here, '../..');

const findings = reviewRecordFindings(root, { pullRequest: onPullRequest() });

describe('review and verification records', () => {
  it('gives every executed plan a review record', () => {
    expect(findings.missing).toEqual([]);
  });

  it('has no unfilled placeholder in a record that exists', () => {
    expect(findings.placeholders).toEqual([]);
  });

  it('gives every review record a Learnings routed section', () => {
    expect(findings.unrouted).toEqual([]);
  });

  it('lists every test the plan marks in a Tests changed section', () => {
    expect(findings.tests).toEqual([]);
  });
});
