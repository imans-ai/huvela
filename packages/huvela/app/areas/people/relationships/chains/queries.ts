/**
 * The composables of the `relationships/chains` client group: one per read and one per command of
 * its routes, so the section and the forms never write a path.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';
import type { HandoverView } from '../core/types';
import type { ChainView, EndingOptions, EndingView, FormerWorker, LeavingReport, MovementState, SuccessionKind, SuccessorResult, TransferView } from './types';

const BASE = '/api/huvela/ui/people';

/** A Person's relationships as a chain: predecessors, successors, recognised service, ends and actions. */
export function useChain(personId: MaybeRefOrGetter<string>): HuvelaQuery<ChainView> {
  return useHuvelaQuery<ChainView>(() => `${BASE}/persons/${toValue(personId)}/chain`, {
    isEmpty: data => data.chapters.length === 0,
  });
}

/** The termination reasons a Legal Entity offers. */
export function useEndingOptions(legalEntityId: MaybeRefOrGetter<string>): HuvelaQuery<EndingOptions> {
  return useHuvelaQuery<EndingOptions>(`${BASE}/endings/options`, {
    enabled: () => !!toValue(legalEntityId),
    query: () => ({ legalEntityId: toValue(legalEntityId) }),
  });
}

export interface TerminationPayload {
  readonly lastDay: string;
  readonly reasonCode: string;
}

export function useRequestTermination(relationshipId: MaybeRefOrGetter<string>): HuvelaCommand<TerminationPayload, EndingView> {
  return useHuvelaCommand<TerminationPayload, EndingView>('POST', () => `${BASE}/relationships/${toValue(relationshipId)}/termination`);
}

/** The termination step handed over to `journeys`: opens an Offboarding Case instead of the Movement (send the relationship's version). */
export function useHandOverTermination(relationshipId: MaybeRefOrGetter<string>): HuvelaCommand<TerminationPayload, HandoverView> {
  return useHuvelaCommand<TerminationPayload, HandoverView>('POST', () => `${BASE}/relationships/${toValue(relationshipId)}/offboarding`);
}

export function useRequestReinstatement(relationshipId: MaybeRefOrGetter<string>): HuvelaCommand<{ reasonCode: string | null }, EndingView> {
  return useHuvelaCommand<{ reasonCode: string | null }, EndingView>('POST', () => `${BASE}/relationships/${toValue(relationshipId)}/reinstatement`);
}

/** The Movement engine's answer to withdraw, submit and cancel, as far as the section reads it. */
export interface MovementOutcome {
  readonly id: string;
  readonly state: MovementState;
  readonly version: number;
}

/** Cancels an applied termination whose last day has not passed (the engine's `cancelMovement`; send the Movement's version). */
export function useCancelTermination(movementId: MaybeRefOrGetter<string>): HuvelaCommand<{ reason: string }, MovementOutcome> {
  return useHuvelaCommand<{ reason: string }, MovementOutcome>('POST', () => `${BASE}/movements/${toValue(movementId)}/cancel`);
}

/** Withdraws a termination, reinstatement or transfer not settled yet (the engine's `withdrawMovement`; send the Movement's version). */
export function useWithdrawEnding(movementId: MaybeRefOrGetter<string>): HuvelaCommand<{ reason: string | null }, MovementOutcome> {
  return useHuvelaCommand<{ reason: string | null }, MovementOutcome>('POST', () => `${BASE}/movements/${toValue(movementId)}/withdraw`);
}

/** Submits again a termination or reinstatement its approver returned (the engine's `submitMovement`; send the Movement's version). */
export function useResubmitEnding(movementId: MaybeRefOrGetter<string>): HuvelaCommand<Record<string, never>, MovementOutcome> {
  return useHuvelaCommand<Record<string, never>, MovementOutcome>('POST', () => `${BASE}/movements/${toValue(movementId)}/submit`);
}

export interface SuccessorPayload {
  readonly predecessorRelationshipId: string | null;
  readonly externalPredecessor: string | null;
  readonly personId: string | null;
  readonly successionKind: SuccessionKind;
  readonly legalEntityId: string;
  readonly kind: string;
  readonly start: string;
  readonly contractTerms: {
    readonly category: string | null;
    readonly contractType: 'indefinite' | 'fixed_term';
    readonly contractSubtype: string | null;
    readonly plannedEnd: string | null;
    readonly weeklyHours: string | null;
  };
  readonly facts: Readonly<Record<string, unknown>>;
  /** Omitted: the succession kind's default. */
  readonly recognisedServiceFrom?: string | null;
  readonly workEmail: string | null;
}

export function useDraftSuccessor(): HuvelaCommand<SuccessorPayload, SuccessorResult> {
  return useHuvelaCommand<SuccessorPayload, SuccessorResult>('POST', `${BASE}/relationships/successors`);
}

export interface TransferPayload {
  readonly destinationLegalEntityId: string;
  readonly start: string;
  readonly reasonCode: string | null;
  readonly facts: Readonly<Record<string, unknown>>;
  readonly recognisedServiceFrom?: string | null;
}

export function useTransfer(relationshipId: MaybeRefOrGetter<string>): HuvelaCommand<TransferPayload, TransferView> {
  return useHuvelaCommand<TransferPayload, TransferView>('POST', () => `${BASE}/relationships/${toValue(relationshipId)}/transfer`);
}

export interface CorrectChainPayload {
  readonly recognisedServiceFrom: string | null;
  readonly reason: string;
}

export function useCorrectChain(relationshipId: MaybeRefOrGetter<string>): HuvelaCommand<CorrectChainPayload, { version: number }> {
  return useHuvelaCommand<CorrectChainPayload, { version: number }>('POST', () => `${BASE}/relationships/${toValue(relationshipId)}/chain`);
}

/** Rehire detection: among some Persons, those whose every relationship has ended. */
export function useFormerWorkers(): HuvelaCommand<{ personIds: readonly string[] }, readonly FormerWorker[]> {
  return useHuvelaCommand<{ personIds: readonly string[] }, readonly FormerWorker[]>('POST', `${BASE}/former-workers`);
}

/** The viewer's reports whose last day is ahead. */
export function useLeavingReports(): HuvelaQuery<readonly LeavingReport[]> {
  return useHuvelaQuery<readonly LeavingReport[]>(`${BASE}/leaving-reports`, {
    isEmpty: data => data.length === 0,
  });
}
