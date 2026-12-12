// Shared machinery: no part of this file is project-owned.
/**
 * What may start a project's own workflows, checked against a record.
 *
 * Every automatic trigger (every event but workflow_dispatch and workflow_call) of a
 * workflow in .github/workflows/ must have an entry in .github/workflow-triggers.yaml
 * saying how often it starts, what it bills and why. Four kinds of finding: a trigger
 * with no entry, an entry with no trigger, any workflow_run, and a push, pull_request or
 * pull_request_target trigger with no branch, path or tag filter outside the workflow
 * that calls the pipeline. An entry's `exception`, a non-empty string, lets through the
 * last two for that trigger.
 *
 * Reads files only: it cannot see a job that starts a runner and exits at once. Only
 * measuring finds that, with .tropis/scripts/ci-minutes.mjs.
 *
 * Installed at .tropis/scripts/ and called by .tropis/guards/workflow-triggers.test.js.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import YAML from './load-yaml.mjs';

export const RECORD = '.github/workflow-triggers.yaml';

const MANUAL = new Set(['workflow_dispatch', 'workflow_call']);
const FILTERS = ['branches', 'branches-ignore', 'paths', 'paths-ignore', 'tags', 'tags-ignore'];
const FILTERED_EVENTS = new Set(['push', 'pull_request', 'pull_request_target']);
const FIELDS = ['workflow', 'event', 'starts', 'bills', 'why'];
const PIPELINE_CALL = /\/(tropis|project)-pipeline\.yml$/;

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const filled = (v) => typeof v === 'string' && v.trim() !== '';

/**
 * The event names under a parsed `on:` other than workflow_dispatch and workflow_call,
 * in the order written.
 * @param {unknown} on a string, an array of names or a map keyed by name
 * @returns {string[]}
 */
export function automaticEvents(on) {
  let names = [];
  if (typeof on === 'string') names = [on];
  else if (Array.isArray(on)) names = on.filter((n) => typeof n === 'string');
  else if (isMap(on)) names = Object.keys(on);
  return names.filter((n) => !MANUAL.has(n));
}

function parseWorkflow({ file, text }) {
  let doc;
  try {
    doc = YAML.parse(text);
  } catch {
    return { file, failed: true, events: [], filtered: new Set(), caller: false };
  }
  // yaml (YAML 1.2 core) reads the key `on` as a string; accept the boolean form too.
  const on = isMap(doc) ? (doc.on ?? doc[true]) : undefined;
  const events = automaticEvents(on);
  const filtered = new Set(
    events.filter((e) => isMap(on) && isMap(on[e]) && FILTERS.some((f) => f in on[e])),
  );
  const jobs = isMap(doc) && isMap(doc.jobs) ? Object.values(doc.jobs) : [];
  const caller = jobs.some((j) => isMap(j) && typeof j.uses === 'string' && PIPELINE_CALL.test(j.uses));
  return { file, failed: false, events, filtered, caller };
}

/**
 * @param {{ file: string, text: string }[]} workflows `file` is the name in .github/workflows/
 * @param {string | null} record the record file's text, or null when there is none
 * @returns {string[]} findings: the record's shape, then each workflow's triggers, then
 *   the entries that start nothing
 */
export function triggerFindings(workflows, record) {
  const findings = [];
  const parsed = workflows.map(parseWorkflow);
  for (const w of parsed) {
    if (w.failed) findings.push(`.github/workflows/${w.file}: not valid YAML, so its triggers were not read`);
  }

  let entries = [];
  const recordFindings = [];
  if (record !== null) {
    let doc;
    let ok = true;
    try {
      doc = YAML.parse(record);
    } catch {
      ok = false;
      recordFindings.push(`${RECORD}: not valid YAML`);
    }
    if (ok) {
      if (isMap(doc) && Array.isArray(doc.triggers)) entries = doc.triggers;
      else recordFindings.push(`${RECORD}: holds no list under triggers`);
    }
  }

  const seen = new Set();
  const entryFor = new Map();
  entries.forEach((e, i) => {
    const n = i + 1;
    const item = isMap(e) ? e : {};
    for (const f of FIELDS) {
      if (!filled(item[f])) recordFindings.push(`${RECORD}, entry ${n}: has no ${f}`);
    }
    if ('exception' in item && !filled(item.exception)) {
      recordFindings.push(`${RECORD}, entry ${n}: its exception states no reason`);
    }
    if (filled(item.workflow) && filled(item.event)) {
      const key = `${item.workflow}\u0000${item.event}`;
      if (seen.has(key)) {
        recordFindings.push(`${RECORD}, entry ${n}: records ${item.workflow}, ${item.event} again. Keep one entry for each trigger.`);
      } else {
        seen.add(key);
        entryFor.set(key, item);
      }
    }
  });

  const starting = new Set();
  const triggerFindingsList = [];
  for (const w of parsed) {
    for (const event of w.events) {
      const key = `${w.file}\u0000${event}`;
      starting.add(key);
      const item = entryFor.get(key);
      if (!item) {
        triggerFindingsList.push(`.github/workflows/${w.file}, ${event}: starts this workflow and has no entry in ${RECORD}. Add one saying how often it starts, what it bills for each merged pull request and why.`);
      }
      const excepted = item !== undefined && filled(item.exception);
      if (event === 'workflow_run' && !excepted) {
        triggerFindingsList.push(`.github/workflows/${w.file}, workflow_run: starts this workflow after every run of the workflows it names, however that run ended. Put the work in that workflow, as a job that needs the one it waits on, or record an exception saying why it cannot.`);
      }
      if (FILTERED_EVENTS.has(event) && !w.filtered.has(event) && !w.caller && !excepted) {
        triggerFindingsList.push(`.github/workflows/${w.file}, ${event}: has no branch, path or tag filter, so every ${event} starts it. Filter it by branches, paths or tags, or record an exception saying why it needs none.`);
      }
    }
  }

  const orphans = [];
  entries.forEach((e, i) => {
    if (!isMap(e) || !filled(e.workflow) || !filled(e.event)) return;
    if (!starting.has(`${e.workflow}\u0000${e.event}`)) {
      orphans.push(`${RECORD}, entry ${i + 1}: records ${e.workflow}, ${e.event}, which starts nothing in .github/workflows. Remove the entry, or restore the trigger.`);
    }
  });

  return [...findings, ...recordFindings, ...triggerFindingsList, ...orphans];
}

/**
 * Runs triggerFindings on a project: every workflow in <root>/.github/workflows/ and its
 * record, when it has one.
 * @param {string} root
 * @returns {string[]}
 */
export function projectFindings(root) {
  const dir = join(root, '.github/workflows');
  const workflows = existsSync(dir)
    ? readdirSync(dir)
      .filter((f) => /\.ya?ml$/.test(f))
      .sort()
      .map((file) => ({ file, text: readFileSync(join(dir, file), 'utf8') }))
    : [];
  const path = join(root, RECORD);
  return triggerFindings(workflows, existsSync(path) ? readFileSync(path, 'utf8') : null);
}
