/**
 * The structures group's composables: its reads. Exported by the group's client entry; the
 * components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaQuery } from '../../../kernel/screens';
import type {
  ArchitectureStatus, DraftDetail, GradeMappings, GradeRow, MyRangeView, OffCycleChangeView, OffCycleState, PayPlanRow, PoliciesView, StructureDetail, StructureRow,
  TeamPayView, Worklist, WorklistKind,
} from './model';

const BASE = '/api/huvela/ui/compensation';

export function useArchitectureStatus(): HuvelaQuery<ArchitectureStatus> {
  return useHuvelaQuery<ArchitectureStatus>(`${BASE}/status`);
}

export function useGrades(filter: MaybeRefOrGetter<{ includeInactive?: boolean }> = {}): HuvelaQuery<readonly GradeRow[]> {
  return useHuvelaQuery<readonly GradeRow[]>(`${BASE}/grades`, {
    query: () => ({ includeInactive: toValue(filter).includeInactive ? 'true' : undefined }),
    isEmpty: rows => rows.length === 0,
  });
}

export function useGradeMappings(on: MaybeRefOrGetter<string> = ''): HuvelaQuery<GradeMappings> {
  return useHuvelaQuery<GradeMappings>(`${BASE}/grade-mappings`, {
    query: () => ({ on: toValue(on) || undefined }),
    isEmpty: view => view.rows.length === 0,
  });
}

export function usePayPlans(): HuvelaQuery<readonly PayPlanRow[]> {
  return useHuvelaQuery<readonly PayPlanRow[]>(`${BASE}/pay-plans`, { isEmpty: rows => rows.length === 0 });
}

export function useStructures(filter: MaybeRefOrGetter<{ on?: string; includeRetired?: boolean }> = {}): HuvelaQuery<readonly StructureRow[]> {
  return useHuvelaQuery<readonly StructureRow[]>(`${BASE}/structures`, {
    query: () => {
      const value = toValue(filter);
      return { on: value.on || undefined, includeRetired: value.includeRetired ? 'true' : undefined };
    },
    isEmpty: rows => rows.length === 0,
  });
}

export function useStructure(id: MaybeRefOrGetter<string>, on: MaybeRefOrGetter<string> = ''): HuvelaQuery<StructureDetail> {
  return useHuvelaQuery<StructureDetail>(() => `${BASE}/structures/${toValue(id)}`, { query: () => ({ on: toValue(on) || undefined }) });
}

export function useDrafts(structureId: MaybeRefOrGetter<string>): HuvelaQuery<readonly DraftDetail[]> {
  return useHuvelaQuery<readonly DraftDetail[]>(`${BASE}/drafts`, { query: () => ({ structureId: toValue(structureId) }) });
}

export function useDraft(id: MaybeRefOrGetter<string>): HuvelaQuery<DraftDetail> {
  return useHuvelaQuery<DraftDetail>(() => `${BASE}/drafts/${toValue(id)}`);
}

export function usePolicies(): HuvelaQuery<PoliciesView> {
  return useHuvelaQuery<PoliciesView>(`${BASE}/policies`);
}

export function useMyRange(): HuvelaQuery<MyRangeView> {
  return useHuvelaQuery<MyRangeView>(`${BASE}/me/range`, { isEmpty: view => view.rows.length === 0 });
}

export function useTeamPay(): HuvelaQuery<TeamPayView> {
  return useHuvelaQuery<TeamPayView>(`${BASE}/team/pay`);
}

export function useWorklist(kind: MaybeRefOrGetter<WorklistKind>, on: MaybeRefOrGetter<string> = ''): HuvelaQuery<Worklist> {
  return useHuvelaQuery<Worklist>(() => `${BASE}/worklists/${toValue(kind) === 'below_minimum' ? 'below-minimum' : 'outside-range'}`, {
    query: () => ({ on: toValue(on) || undefined }),
    isEmpty: view => view.pay === 'supported' && view.rows.length === 0,
  });
}

export function useOffCycleChanges(states: MaybeRefOrGetter<readonly OffCycleState[]> = []): HuvelaQuery<readonly OffCycleChangeView[]> {
  return useHuvelaQuery<readonly OffCycleChangeView[]>(`${BASE}/pay-changes`, {
    query: () => {
      const value = toValue(states);
      return { states: value.length > 0 ? value.join(',') : undefined };
    },
    isEmpty: rows => rows.length === 0,
  });
}
