/**
 * What the `import` kernel module registers at boot, called from its composition file: the Import
 * Run's and the staged row's subject kinds, the disposal handler, the validation and commit jobs,
 * and the demonstration sheet (offered only on demo Organizations).
 */
import { registerAppJobHandler } from '@imans/app-kit/server';
import { type Provision, contextForJob } from '../http';
import type { Clock } from '../time';
import { Id, subjectKinds } from '../ids';
import { registerMergeRepoint } from '../people-port';
import { registerWorkHandler } from '../scheduler';
import { demoSheet } from './demo-sheet';
import { importMergeRepoint } from './merge';
import { COMMIT_JOB, VALIDATE_JOB, disposeRun, disposeRunHandler, importJobAuthority, importRowKind, importRunKind, runCommit, runValidation } from './runs';
import { registerSheet } from './sheets';

/** The validation and commit jobs; `clock` is for tests (jobs read the system clock otherwise). */
export function registerImportJobs(options: { clock?: Clock; provide?: readonly Provision[] } = {}): void {
  registerAppJobHandler(VALIDATE_JOB, async (job) => {
    await runValidation(contextForJob(job, { name: VALIDATE_JOB, ...options }), Id.parse(String(job.payload.runId)), importJobAuthority.optional().parse(job.payload.authority));
  });
  registerAppJobHandler(COMMIT_JOB, async (job) => {
    await runCommit(contextForJob(job, { name: COMMIT_JOB, ...options }), Id.parse(String(job.payload.runId)), importJobAuthority.optional().parse(job.payload.authority));
  });
}

export function registerImport(): void {
  subjectKinds.register(importRunKind, 'import');
  subjectKinds.register(importRowKind, 'import');
  registerWorkHandler(disposeRun, disposeRunHandler);
  registerImportJobs();
  registerSheet(demoSheet);
  registerMergeRepoint(importMergeRepoint);
}
