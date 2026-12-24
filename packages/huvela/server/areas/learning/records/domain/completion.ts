export type ActivityOutcome = 'completed' | 'passed' | 'failed';

export function completion(
  activities: readonly { key: string; kind: string; required: boolean }[],
  outcomes: Readonly<Record<string, ActivityOutcome>>,
  attendance: { scheduled: number; attended: number; minimum: number },
): ActivityOutcome | 'incomplete' | 'no_show' {
  if (attendance.scheduled > 0 && attendance.attended === 0) return 'no_show';
  if (attendance.attended * 100 < attendance.scheduled * attendance.minimum) return 'incomplete';
  const required = activities.filter(activity => activity.required && activity.kind !== 'session_attendance');
  if (required.some(activity => !Object.hasOwn(outcomes, activity.key))) return 'incomplete';
  if (required.some(activity => outcomes[activity.key] === 'failed')) return 'failed';
  return required.some(activity => outcomes[activity.key] === 'passed') ? 'passed' : 'completed';
}
