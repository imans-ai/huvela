/**
 * The positions group's composables: its reads and the switch. Exported by the group's client entry
 * (`./index.ts`); the components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { BackfillResult, Occupancy, OrgSettings, PositionChoices, PositionDetail, PositionList } from './model';

const BASE = '/api/huvela/ui/org';

/** Whether position management is on (the Organization's design settings). */
export function useOrgSettings(): HuvelaQuery<OrgSettings> {
  return useHuvelaQuery<OrgSettings>(`${BASE}/settings`);
}

/** The Positions on a date, optionally of one unit or one occupancy, closed ones only when asked. */
export function usePositions(filter: MaybeRefOrGetter<{ on?: string; unitId?: string; occupancy?: Occupancy | ''; includeClosed?: boolean }> = {}): HuvelaQuery<PositionList> {
  return useHuvelaQuery<PositionList>(`${BASE}/positions`, {
    query: () => {
      const value = toValue(filter);
      return {
        on: value.on || undefined,
        unitId: value.unitId || undefined,
        occupancy: value.occupancy || undefined,
        includeClosed: value.includeClosed ? 'true' : undefined,
      };
    },
    isEmpty: list => list.enabled && list.positions.length === 0,
  });
}

/** One Position on a date, with its history and holdings. */
export function usePosition(id: MaybeRefOrGetter<string>, on: MaybeRefOrGetter<string> = ''): HuvelaQuery<PositionDetail> {
  return useHuvelaQuery<PositionDetail>(() => `${BASE}/positions/${toValue(id)}`, { query: () => ({ on: toValue(on) || undefined }) });
}

/** What the Position picker offers on a date for a Legal Entity, plus the Position already referenced. */
export function usePositionChoices(scope: MaybeRefOrGetter<{ on?: string; legalEntityId?: string | null; includeId?: string | null }> = {}): HuvelaQuery<PositionChoices> {
  return useHuvelaQuery<PositionChoices>(`${BASE}/position-choices`, {
    query: () => {
      const value = toValue(scope);
      return { on: value.on || undefined, legalEntityId: value.legalEntityId || undefined, includeId: value.includeId || undefined };
    },
  });
}

/** Switches position management on and runs the backfill. */
export function useEnablePositions(): HuvelaCommand<Record<string, never>, BackfillResult> {
  return useHuvelaCommand<Record<string, never>, BackfillResult>('POST', `${BASE}/positions/enable`);
}
