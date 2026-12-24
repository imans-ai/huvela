import { LocalDate } from '../../../../kernel/time';
import type { GoalStatus } from '../../plans/domain/model';

export type AgendaReason = 'at_risk' | 'off_track' | 'stale' | 'revised' | 'dependency' | 'closing_soon';

export function agendaReasons(input: { status?: GoalStatus; stale?: boolean; revised?: boolean; dependency?: boolean; dueOn: LocalDate; heldOn: LocalDate }): AgendaReason[] {
  const reasons: AgendaReason[] = [];
  if (input.status === 'at_risk' || input.status === 'off_track') reasons.push(input.status);
  if (input.stale) reasons.push('stale');
  if (input.revised) reasons.push('revised');
  if (input.dependency) reasons.push('dependency');
  if (input.dueOn >= input.heldOn && input.dueOn <= LocalDate.addDays(input.heldOn, 7)) reasons.push('closing_soon');
  return reasons;
}
