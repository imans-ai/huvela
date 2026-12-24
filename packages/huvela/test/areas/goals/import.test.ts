import { expect, it } from 'vitest';
import { collectiveGoals, goal } from '../../../server/areas/goals';
import { COMMIT_JOB, VALIDATE_JOB, commitRun, getRun, previewRun, registerImportJobs, revertRun, startRun, validateRun } from '../../../server/kernel/import';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { grantFor } from '../../support';
import { day, world } from './world';

const file = (name: string, csv: string) => ({ name, content: Buffer.from(csv).toString('base64') });

it('validates, previews, commits and reverts a goal and its Key Results from two sheets', async () => {
  const w = await world();
  await grantFor(w.t, w.t, { capabilities: ['huvela.import.prepare', 'huvela.import.commit', 'huvela.goals.use', 'huvela.goals.manage'], dataClasses: ['performance', 'directory', 'employment'] });
  registerImportJobs({ clock: w.t.clock, provide: [providePeoplePort(w.t.people)] });
  const run = await startRun(w.t.ctx, { mode: 'changes', cutoverDate: day('2027-01-01'), files: [
    file('goals.goals.csv', `Code [code],Cycle [cycle_code],Owner kind [owner_kind],Accountable [accountable],Title [title]\nshared,h1-2027,organization,${w.mara.relationshipId},Improve operations`),
    file('goals.key_results.csv', 'Goal [goal_code],Code [line_code],Title [title],Kind [kind]\nshared,ready,Trial complete,binary'),
  ] });
  await validateRun(w.t.ctx, { runId: run.id }, { expectedVersion: run.version });
  await w.t.jobs.run({ name: VALIDATE_JOB });
  const validated = await getRun(w.t.ctx, { runId: run.id });
  expect(await previewRun(w.t.ctx, { runId: run.id, sheet: 'goals.goals' })).toMatchObject({ rows: [{ issues: [] }] });
  expect(validated).toMatchObject({ state: 'validated', counts: { create: 2 } });
  const preview = await previewRun(w.t.ctx, { runId: run.id, sheet: 'goals.key_results' });
  expect(preview.rows).toMatchObject([{ action: 'create' }]);
  await commitRun(w.t.ctx, { runId: run.id }, { expectedVersion: validated.version });
  await w.t.jobs.run({ name: COMMIT_JOB });
  const committed = await getRun(w.t.ctx, { runId: run.id });
  expect(committed.state).toBe('committed');
  const [draft] = await collectiveGoals(w.t.ctx, { cycleId: w.h1.id });
  expect(await goal(w.t.ctx, { goalId: draft!.id })).toMatchObject({ state: 'draft', keyResults: [{ title: 'Trial complete' }] });
  expect((await revertRun(w.t.ctx, { runId: run.id }, { expectedVersion: committed.version })).state).toBe('reverted');
  expect(await goal(w.t.ctx, { goalId: draft!.id })).toMatchObject({ state: 'cancelled', keyResults: [] });
});
