/**
 * The `development` group's reads and commands for the screens: one composable per route of
 * `/api/huvela/ui/performance/development`.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type {
  DevelopmentOptions, ItemChanged, ObjectiveInput, PersonPlans, PlanChanged, ProgressInput, Proposal, SaveActionInput, SaveObjectiveInput, TeamPlanRow,
} from './types';

const BASE = '/api/huvela/ui/performance/development';
const id = (value: MaybeRefOrGetter<string>) => encodeURIComponent(toValue(value));

/** The viewer's own plans; a viewer linked to no Person gets the no-access state. */
export function useMyPlan(): HuvelaQuery<PersonPlans> {
  return useHuvelaQuery<PersonPlans>(`${BASE}/mine`);
}

/** One Person's plans as the viewer may read them (the Person, their manager, HR, a mentor). */
export function usePlanFor(personId: MaybeRefOrGetter<string>): HuvelaQuery<PersonPlans> {
  return useHuvelaQuery<PersonPlans>(() => `${BASE}/people/${id(personId)}`);
}

/** The plans of the viewer's direct reports. */
export function useTeamPlans(): HuvelaQuery<TeamPlanRow[]> {
  return useHuvelaQuery<TeamPlanRow[]>(`${BASE}/team`);
}

/** The action kinds and objective reference kinds a plan may use. */
export function useDevelopmentOptions(): HuvelaQuery<DevelopmentOptions> {
  return useHuvelaQuery<DevelopmentOptions>(`${BASE}/options`);
}

/** The objectives a released review's gaps propose; nothing is written. */
export function useProposal(reviewId: MaybeRefOrGetter<string>): HuvelaQuery<Proposal> {
  return useHuvelaQuery<Proposal>(() => `${BASE}/proposals/${id(reviewId)}`);
}

export interface DraftPlanState {
  personId?: string | null;
  title: string;
  targetOn: string | null;
  objectives?: ObjectiveInput[] | null;
}

/** Drafts a plan: the viewer's own (active at once) or a report's (a draft they accept). */
export function useDraftPlan() {
  return useHuvelaCommand<DraftPlanState, PlanChanged>('POST', `${BASE}/plans`);
}

/** The commands about one plan. */
export function usePlanCommands(planId: MaybeRefOrGetter<string>) {
  const base = () => `${BASE}/plans/${id(planId)}`;
  return {
    accept: useHuvelaCommand<Record<string, never>, PlanChanged>('POST', () => `${base()}/accept`),
    activate: useHuvelaCommand<Record<string, never>, PlanChanged>('POST', () => `${base()}/activate`),
    complete: useHuvelaCommand<Record<string, never>, PlanChanged>('POST', () => `${base()}/complete`),
    cancel: useHuvelaCommand<Record<string, never>, PlanChanged>('POST', () => `${base()}/cancel`),
    saveObjective: useHuvelaCommand<SaveObjectiveInput, ItemChanged>('POST', () => `${base()}/objectives`),
    saveAction: useHuvelaCommand<SaveActionInput, ItemChanged>('POST', () => `${base()}/actions`),
  };
}

/** Records progress on one action. */
export function useActionProgress(actionId: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<ProgressInput, ItemChanged>('POST', () => `${BASE}/actions/${id(actionId)}/progress`);
}
