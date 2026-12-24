/**
 * The `rosters` group's reads and commands, and those of Overtime Authorisations, as screens use
 * them (`app/kernel/screens/README.md`).
 */
import type { MaybeRefOrGetter } from 'vue';
import { toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type {
  MyRosterView, NewRosterInput, OvertimeInput, OvertimeLens, OvertimeView, PublicationPreview, PublishResult, RosterSummary, RosterVersionSummary, RosterView,
} from './types';

const BASE = '/api/huvela/ui/worktime';

/** The rosters the viewer plans, newest range first. */
export function useRosters() {
  return useHuvelaQuery<RosterSummary[]>(`${BASE}/rosters`, { isEmpty: rows => rows.length === 0 });
}

/** One roster's grid: the saved draft and the version in force of each member the viewer plans. */
export function useRoster(rosterId: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<RosterView>(() => `${BASE}/rosters/${toValue(rosterId)}`);
}

/** What publishing the saved draft would change, and the findings of the checks. */
export function usePublicationPreview(rosterId: MaybeRefOrGetter<string>, revision: MaybeRefOrGetter<number>) {
  return useHuvelaQuery<PublicationPreview>(() => `${BASE}/rosters/${toValue(rosterId)}/preview`, { query: () => ({ revision: toValue(revision) }) });
}

/** The roster's published versions, newest first. */
export function useRosterVersions(rosterId: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<RosterVersionSummary[]>(() => `${BASE}/rosters/${toValue(rosterId)}/versions`, { isEmpty: rows => rows.length === 0 });
}

/** The worker's own days of a range and their Crew's published roster. */
export function useMyRoster(range: MaybeRefOrGetter<{ from?: string; to?: string }> = {}) {
  return useHuvelaQuery<MyRosterView>(`${BASE}/me/roster`, {
    query: () => ({ ...toValue(range) }),
    isEmpty: view => view.relationships.length === 0,
  });
}

/** Creates a roster with an empty draft. */
export function useCreateRoster() {
  return useHuvelaCommand<NewRosterInput, RosterView>('POST', `${BASE}/rosters`);
}

/** Replaces a roster's draft (send the version it was read at). */
export function useSaveRoster(rosterId: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<NewRosterInput, RosterView>('PATCH', () => `${BASE}/rosters/${toValue(rosterId)}`);
}

/** Publishes the saved draft as the next Roster Version (send the roster's version). */
export function usePublishRoster(rosterId: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<{ overrideReason: string | null }, PublishResult>('POST', () => `${BASE}/rosters/${toValue(rosterId)}/publish`);
}

const OVERTIME_ROUTE: Readonly<Record<OvertimeLens, string>> = { me: `${BASE}/me/overtime`, team: `${BASE}/team/overtime`, time: `${BASE}/overtime` };

/** Overtime Authorisations through a lens: the worker's own, the current reports', a specialist's population. */
export function useOvertime(lens: OvertimeLens) {
  return useHuvelaQuery<OvertimeView[]>(OVERTIME_ROUTE[lens], { isEmpty: rows => rows.length === 0 });
}

/** Asks an Overtime Authorisation: the worker for themself, a manager for a report. */
export function useRequestOvertime() {
  return useHuvelaCommand<OvertimeInput, OvertimeView>('POST', `${BASE}/overtime`);
}

/** Withdraws a pending request (send its version). */
export function useWithdrawOvertime() {
  let target = '';
  const command = useHuvelaCommand<Record<string, never>, OvertimeView>('POST', () => `${BASE}/overtime/${target}/withdraw`);
  return {
    get pending() {
      return command.pending;
    },
    get message() {
      return command.message;
    },
    run: (item: Pick<OvertimeView, 'id' | 'version'>) => {
      target = item.id;
      return command.run({}, { expectedVersion: item.version });
    },
  };
}
