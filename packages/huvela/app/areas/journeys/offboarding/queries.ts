/**
 * The offboarding group's reads and commands for the screens: one composable per route of
 * `/api/huvela/ui/journeys/offboarding`.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type {
  Acknowledgement, CaseChanged, CaseSummary, CommunicationMode, HandoverState, Modality, OffboardingCaseView, OffboardingState, ReducedHoursOption, Regime, RehireCategory,
} from './types';

const BASE = '/api/huvela/ui/journeys/offboarding';

export interface OffboardingFilter {
  readonly state?: OffboardingState | null;
}

/** HR's list of Offboarding Cases, the soonest last day first. */
export function useOffboardingCases(filter: MaybeRefOrGetter<OffboardingFilter> = {}) {
  return useHuvelaQuery<CaseSummary[]>(BASE, {
    query: () => ({ state: toValue(filter).state ?? undefined }),
    isEmpty: rows => rows.length === 0,
  });
}

/** One Offboarding Case for HR. */
export function useOffboardingCase(caseId: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<OffboardingCaseView>(() => `${BASE}/${encodeURIComponent(toValue(caseId))}`);
}

export interface PlanBody {
  readonly caseId: string;
  readonly regime: Regime;
  readonly requestedLastDay: string | null;
  readonly reducedHoursOption: ReducedHoursOption | null;
  readonly announceFrom: string | null;
  readonly modality?: Modality | null;
}

export interface CommunicationBody {
  readonly caseId: string;
  readonly communicatedAt: string;
  readonly mode: CommunicationMode;
  readonly witnesses: readonly string[];
  readonly acknowledgement: Acknowledgement;
}

export interface HandoverBody {
  readonly caseId: string;
  readonly items: readonly {
    readonly id: string | null;
    readonly topic: string;
    readonly description: string | null;
    readonly successorPersonId: string | null;
    readonly state: HandoverState;
    readonly dueOn: string | null;
  }[];
}

interface Changed {
  readonly id: string;
  readonly state: string;
  readonly version: number;
}

/** Every command of a case, by route. */
export function useOffboardingCommands() {
  return {
    open: useHuvelaCommand<{ caseId: string }, CaseChanged>('POST', BASE),
    plan: useHuvelaCommand<PlanBody, CaseChanged>('POST', `${BASE}/plan`),
    revise: useHuvelaCommand<PlanBody, CaseChanged>('POST', `${BASE}/revise`),
    assess: useHuvelaCommand<{ caseId: string }, { revision: number; version: number }>('POST', `${BASE}/assess`),
    attest: useHuvelaCommand<{ caseId: string; source: string; code: string; statement: string }, { revision: number; version: number }>('POST', `${BASE}/attest`),
    submit: useHuvelaCommand<{ caseId: string }, CaseChanged>('POST', `${BASE}/submit`),
    addMember: useHuvelaCommand<{ caseId: string; personId: string }, CaseChanged>('POST', `${BASE}/need-to-know`),
    communicate: useHuvelaCommand<CommunicationBody, CaseChanged>('POST', `${BASE}/communication`),
    withdraw: useHuvelaCommand<{ caseId: string; reason: string }, CaseChanged>('POST', `${BASE}/withdraw`),
    handover: useHuvelaCommand<HandoverBody, CaseChanged>('POST', `${BASE}/handover`),
    close: useHuvelaCommand<{ caseId: string }, CaseChanged>('POST', `${BASE}/close`),
    offerExit: useHuvelaCommand<{ caseId: string; scheduledOn: string | null }, Changed>('POST', `${BASE}/exit/offer`),
    recordExit: useHuvelaCommand<{ caseId: string; outcome: 'held' | 'declined'; heldOn: string | null; notes: string | null; departureFactors: readonly string[] }, Changed>('POST', `${BASE}/exit/record`),
    setRehire: useHuvelaCommand<{ caseId: string; category: RehireCategory; note: string }, Changed>('POST', `${BASE}/rehire`),
    confirmRehire: useHuvelaCommand<{ noteId: string }, Changed>('POST', `${BASE}/rehire/confirm`),
  };
}
