import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { Instant } from '../../../kernel/time';
import type { LocalDate } from '../../../kernel/time';
import type { ActivityOutcome } from './domain/completion';

export const attendanceMark = z.discriminatedUnion('state', [
  z.object({ state: z.literal('present') }),
  z.object({ state: z.literal('absent') }),
  z.object({ state: z.literal('excused') }),
  z.object({ state: z.literal('partial'), from: Instant.schema, to: Instant.schema }),
]);
export const attendanceInput = z.object({
  sessionId: Id.schema,
  sessionDateId: Id.schema,
  rows: z.array(z.object({ relationshipId: Id.schema, mark: attendanceMark })).min(1).max(1000),
});
export type AttendanceMark = z.output<typeof attendanceMark>;

export interface AttendedInterval {
  from: Instant;
  to: Instant;
  place: string;
}

export interface InstructorSnapshot {
  personId: Id | null;
  name: string;
  qualification: string;
  registration?: string;
}

export interface RecordSnapshot {
  readonly countsAsWork?: 'required' | 'policy';
  title: string;
  personName: string;
  discreet: boolean;
  programme: string;
  startedOn: LocalDate;
  outcome: ActivityOutcome;
  inPersonMinutes: number;
  distanceMinutes: number;
  intervals: AttendedInterval[];
  instructors: InstructorSnapshot[];
  technicalResponsible: InstructorSnapshot | null;
  trainingKind: 'initial' | 'periodic' | 'eventual';
  reason?: string;
  evidenceIds: Id[];
  pedagogicalProjectId?: Id;
  activityScores?: { activityKey: string; correct: number; total: number; passMark: number }[];
  incompleteForInspection: boolean;
}
