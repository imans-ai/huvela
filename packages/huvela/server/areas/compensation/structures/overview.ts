/**
 * What job architecture and pay guidance an Organization has set up, so screens can hide range
 * features where there is nothing to show and say what would make them appear: nothing is
 * mandatory, and "ranges are not set up" is a normal state, never an error.
 */
import { defineQuery } from '../../../kernel/http';
import type { LocalDate } from '../../../kernel/time';
import { listJobFamilies, listJobLevels, listJobs } from '../../org';
import { listGrades, mappingsOn } from './grades';
import { compensationToday } from './kinds';
import { payFacts } from './ports';
import { allStructures, contentsOn } from './structures';

export interface ArchitectureStatus {
  readonly on: LocalDate;
  readonly jobs: number;
  readonly families: number;
  readonly levels: number;
  readonly grades: number;
  /** Jobs with a grade for the Organization or at least one Legal Entity. */
  readonly mappedJobs: number;
  readonly structures: number;
  /** Structures with a version in force on the date. */
  readonly publishedStructures: number;
  /** Range features apply: at least one grade, one mapping and one structure in force. */
  readonly rangesReady: boolean;
  /** Pay belongs to the `pay` area; `unsupported` until it answers. */
  readonly pay: 'supported' | 'unsupported';
}

export const architectureStatus = defineQuery('compensation.architectureStatus', async (ctx, input: { on?: LocalDate | null }): Promise<ArchitectureStatus> => {
  const on = input.on ?? compensationToday(ctx);
  const structures = (await allStructures(ctx)).filter(row => row.retiredOn === null || on < row.retiredOn);
  const published = await contentsOn(ctx, structures.map(row => row.id), on);
  const mapped = new Set((await mappingsOn(ctx, on)).filter(reading => reading.gradeId !== null).map(reading => reading.jobId));
  const grades = await listGrades(ctx, { on });
  return {
    on,
    jobs: (await listJobs(ctx, { on })).length,
    families: (await listJobFamilies(ctx, { on })).length,
    levels: (await listJobLevels(ctx, { on })).length,
    grades: grades.length,
    mappedJobs: mapped.size,
    structures: structures.length,
    publishedStructures: published.size,
    rangesReady: grades.length > 0 && mapped.size > 0 && published.size > 0,
    pay: payFacts().status,
  };
});
