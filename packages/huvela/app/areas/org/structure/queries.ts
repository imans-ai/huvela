/**
 * The structure group's composables: its reads. Exported by the group's client entry (`./index.ts`); the components
 * of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaQuery } from '../../../kernel/screens';
import type {
  CostCentreRow, JobArchitectureView, JobAttributeSchemas, JobDetail, JobFamilyRow, JobLevelRow, JobRow, OrgChoices, UnitDetail, UnitTree,
} from './model';

const BASE = '/api/huvela/ui/org';

/** The unit tree on a date (today when empty), optionally for one Legal Entity. */
export function useUnitTree(scope: MaybeRefOrGetter<{ on?: string; legalEntityId?: string }> = {}): HuvelaQuery<UnitTree> {
  return useHuvelaQuery<UnitTree>(`${BASE}/units`, {
    query: () => {
      const value = toValue(scope);
      return { on: value.on || undefined, legalEntityId: value.legalEntityId || undefined };
    },
    isEmpty: tree => tree.units.length === 0 && tree.upcoming.length === 0,
  });
}

/** One unit on a date, with its path, children and history. */
export function useUnit(id: MaybeRefOrGetter<string>, on: MaybeRefOrGetter<string> = ''): HuvelaQuery<UnitDetail> {
  return useHuvelaQuery<UnitDetail>(() => `${BASE}/units/${toValue(id)}`, { query: () => ({ on: toValue(on) || undefined }) });
}

/** The Job catalogue on a date. */
export function useJobs(filter: MaybeRefOrGetter<{ on?: string; includeInactive?: boolean; internallyVisible?: boolean | null }> = {}): HuvelaQuery<readonly JobRow[]> {
  return useHuvelaQuery<readonly JobRow[]>(`${BASE}/jobs`, {
    query: () => {
      const value = toValue(filter);
      return {
        on: value.on || undefined,
        includeInactive: value.includeInactive ? 'true' : undefined,
        internallyVisible: typeof value.internallyVisible === 'boolean' ? String(value.internallyVisible) : undefined,
      };
    },
    isEmpty: rows => rows.length === 0,
  });
}

/** One Job on a date, with its history. */
export function useJob(id: MaybeRefOrGetter<string>, on: MaybeRefOrGetter<string> = ''): HuvelaQuery<JobDetail> {
  return useHuvelaQuery<JobDetail>(() => `${BASE}/jobs/${toValue(id)}`, { query: () => ({ on: toValue(on) || undefined }) });
}

/** The Job attributes each Country Pack in use keeps, for the Job form. */
export function useJobAttributeSchemas(): HuvelaQuery<JobAttributeSchemas> {
  return useHuvelaQuery<JobAttributeSchemas>(`${BASE}/job-attributes`);
}

/** The Cost Centres, active today unless `includeInactive`. */
export function useCostCentres(filter: MaybeRefOrGetter<{ includeInactive?: boolean }> = {}): HuvelaQuery<readonly CostCentreRow[]> {
  return useHuvelaQuery<readonly CostCentreRow[]>(`${BASE}/cost-centres`, {
    query: () => ({ includeInactive: toValue(filter).includeInactive ? 'true' : undefined }),
    isEmpty: rows => rows.length === 0,
  });
}

/** What the pickers offer on a date, for one Legal Entity or all. */
export function useOrgChoices(scope: MaybeRefOrGetter<{ on?: string; legalEntityId?: string | null }> = {}): HuvelaQuery<OrgChoices> {
  return useHuvelaQuery<OrgChoices>(`${BASE}/choices`, {
    query: () => {
      const value = toValue(scope);
      return { on: value.on || undefined, legalEntityId: value.legalEntityId || undefined };
    },
  });
}

/** The Job Families and family groups on a date. */
export function useJobFamilies(filter: MaybeRefOrGetter<{ on?: string; includeInactive?: boolean }> = {}): HuvelaQuery<readonly JobFamilyRow[]> {
  return useHuvelaQuery<readonly JobFamilyRow[]>(`${BASE}/job-families`, {
    query: () => {
      const value = toValue(filter);
      return { on: value.on || undefined, includeInactive: value.includeInactive ? 'true' : undefined };
    },
    isEmpty: rows => rows.length === 0,
  });
}

/** The Job Levels by Career Track on a date. */
export function useJobLevels(filter: MaybeRefOrGetter<{ on?: string; includeInactive?: boolean }> = {}): HuvelaQuery<readonly JobLevelRow[]> {
  return useHuvelaQuery<readonly JobLevelRow[]>(`${BASE}/job-levels`, {
    query: () => {
      const value = toValue(filter);
      return { on: value.on || undefined, includeInactive: value.includeInactive ? 'true' : undefined };
    },
    isEmpty: rows => rows.length === 0,
  });
}

/** A Job's family, level and typical next Jobs on a date. */
export function useJobArchitecture(id: MaybeRefOrGetter<string>, on: MaybeRefOrGetter<string> = ''): HuvelaQuery<JobArchitectureView> {
  return useHuvelaQuery<JobArchitectureView>(() => `${BASE}/jobs/${toValue(id)}/architecture`, { query: () => ({ on: toValue(on) || undefined }) });
}
