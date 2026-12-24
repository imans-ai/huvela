/**
 * The composables of the `management` client group: one per read and one per command of its
 * routes, so the screens and forms never write a path. `useMyTeam` is the "my team" composable
 * other screens may use too.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type {
  ActingPayload, AppointmentPreview, AppointmentResult, EndPayload, HeadPayload, MyTeam, OrgSettings, PreviewPayload, ReportingMode, TeamMember,
  TeamSummary, UnitManagement,
} from './types';

const BASE = '/api/huvela/ui/people';

/**
 * "My team" as of today: reports, who is coming and leaving, acting periods. Never the empty state:
 * the screen tells "not linked" from "manages nobody" itself.
 */
export function useMyTeam(): HuvelaQuery<MyTeam> {
  return useHuvelaQuery<MyTeam>(`${BASE}/team`);
}

/** The counts other areas contribute to "My team", over the team as of today; empty when none counted anything. */
export function useTeamSummary(): HuvelaQuery<TeamSummary> {
  return useHuvelaQuery<TeamSummary>(`${BASE}/team-summary`, { isEmpty: summary => summary.items.length === 0 });
}

/** One report's employment basics. */
export function useTeamMember(relationshipId: MaybeRefOrGetter<string>): HuvelaQuery<TeamMember> {
  return useHuvelaQuery<TeamMember>(() => `${BASE}/team/${toValue(relationshipId)}`);
}

/** The management panel of a unit on a date. */
export function useUnitManagement(unitId: MaybeRefOrGetter<string>, on: MaybeRefOrGetter<string> = ''): HuvelaQuery<UnitManagement> {
  return useHuvelaQuery<UnitManagement>(() => `${BASE}/units/${toValue(unitId)}/management`, {
    query: () => (toValue(on) ? { on: toValue(on) } : {}),
  });
}

export function usePreviewAppointment(): HuvelaCommand<PreviewPayload, AppointmentPreview> {
  return useHuvelaCommand<PreviewPayload, AppointmentPreview>('POST', `${BASE}/appointments/preview`);
}

export function useAppointHead(): HuvelaCommand<HeadPayload, AppointmentResult> {
  return useHuvelaCommand<HeadPayload, AppointmentResult>('POST', `${BASE}/appointments/head`);
}

export function useAppointActing(): HuvelaCommand<ActingPayload, AppointmentResult> {
  return useHuvelaCommand<ActingPayload, AppointmentResult>('POST', `${BASE}/appointments/acting`);
}

export function useEndAppointment(id: MaybeRefOrGetter<string>): HuvelaCommand<Omit<EndPayload, 'appointmentId'>, AppointmentResult> {
  return useHuvelaCommand<Omit<EndPayload, 'appointmentId'>, AppointmentResult>('POST', () => `${BASE}/appointments/${toValue(id)}/end`);
}

/** The Organization's design settings (`org`'s route): the default reporting mode of new relationships. */
export function useOrgSettings(): HuvelaQuery<OrgSettings> {
  return useHuvelaQuery<OrgSettings>('/api/huvela/ui/org/settings');
}

export function useSaveReportingMode(): HuvelaCommand<{ defaultReportingMode: ReportingMode }, OrgSettings> {
  return useHuvelaCommand<{ defaultReportingMode: ReportingMode }, OrgSettings>('PATCH', '/api/huvela/ui/org/settings');
}
