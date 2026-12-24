import type { HuvelaCommand } from '../../../kernel/screens';

interface AttendanceGapDecision {
  gapKey: string;
  relationshipId: string;
  date: string;
  revision: string;
  decision: 'no_absence' | 'unjustified';
  typeCode: null;
  note: null;
}

let useClassification: (() => HuvelaCommand<AttendanceGapDecision, unknown>) | undefined;

export function registerAttendanceGapClassification(useCommand: NonNullable<typeof useClassification>): void {
  useClassification = useCommand;
}

export function useAttendanceGapClassification() {
  if (!useClassification) throw new Error('Attendance-gap classification is not registered');
  return useClassification();
}
