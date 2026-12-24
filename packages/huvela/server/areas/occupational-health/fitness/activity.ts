import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { restrictionRows } from '../adaptation/operations';
import { history, subjectOf } from '../exams/store';
import { deriveFitness } from './domain/fitness';
import { effectiveDeterminations } from './operations';

/** No exam, restriction, or clinical fields cross this port. Safety has already checked access. */
export async function medicalClearanceForActivity(ctx: OperationContext, input: { relationshipId: Id; activity: string; activityId: Id; date: LocalDate; fitnessRequired: boolean }): Promise<'cleared' | 'not_cleared' | 'pending' | 'unknown'> {
  const { relationshipId, activity, activityId, date } = input;
  const subject = await subjectOf(ctx, relationshipId, date);
  if (!subject || date < subject.start || (subject.end && date > subject.end)) return 'unknown';
  const restrictions = await restrictionRows(ctx, relationshipId, date);
  if (restrictions.some(row => row.activityIds.includes(activityId))) return 'not_cleared';
  const exams = (await history(ctx, relationshipId)).filter(row => row.state !== 'cancelled' && row.purpose !== 'termination');
  const evidence = await effectiveDeterminations(ctx, exams.map(row => row.id));
  const pending = exams.some(row => row.dueOn <= date && (row.state === 'scheduled' || (row.state === 'performed' && !!row.performedOn && row.performedOn <= date)));
  const scoped = deriveFitness({ evidence, date, scope: { activity }, pending, overdue: false });
  if (scoped.value === 'unfit' || scoped.value === 'restricted') return 'not_cleared';
  const general = deriveFitness({ evidence: evidence.filter(row => !row.activities.length), date, pending: false, overdue: false });
  if (general.value === 'unfit' || general.value === 'restricted') return 'not_cleared';
  if (!input.fitnessRequired) return 'cleared';
  if (pending) return 'pending';
  return scoped.value === 'fit' ? 'cleared' : 'unknown';
}
