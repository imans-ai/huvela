/**
 * The Collective Agreements screens' composables: their reads and commands. Exported by the
 * module's client entry (`./index.ts`); the components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../screens';
import type {
  AgreementDetail, AgreementsView, ApplicabilityOutcome, ApplicabilityOverview, DecisionView, IndividualAgreementView, agreementInput, clauseVersionInput,
  scopeInput,
} from './agreements-types';

const BASE = '/api/huvela/ui/rules';

/** The agreements, newest term first, with the choices a new one needs. */
export function useAgreements(): HuvelaQuery<AgreementsView> {
  return useHuvelaQuery<AgreementsView>(`${BASE}/agreements`, { isEmpty: data => data.agreements.length === 0 });
}

/** One agreement with its clauses and versions. */
export function useAgreement(id: MaybeRefOrGetter<string>): HuvelaQuery<AgreementDetail> {
  return useHuvelaQuery<AgreementDetail>(() => `${BASE}/agreements/${toValue(id)}`);
}

/** Applicability by Establishment, optionally of one agreement. */
export function useApplicability(filter: MaybeRefOrGetter<{ agreementId?: string }> = {}): HuvelaQuery<ApplicabilityOverview> {
  return useHuvelaQuery<ApplicabilityOverview>(`${BASE}/applicability`, {
    query: () => ({ ...toValue(filter) }),
    isEmpty: data => data.establishments.length === 0,
  });
}

/** The individual agreements the viewer may read. */
export function useIndividualAgreements(): HuvelaQuery<readonly IndividualAgreementView[]> {
  return useHuvelaQuery<readonly IndividualAgreementView[]>(`${BASE}/individual-agreements`, { isEmpty: data => data.length === 0 });
}

export function useRegisterAgreement(): HuvelaCommand<ReturnType<typeof agreementInput>, AgreementDetail> {
  return useHuvelaCommand<ReturnType<typeof agreementInput>, AgreementDetail>('POST', `${BASE}/agreements`);
}

export function useAddScope(): HuvelaCommand<ReturnType<typeof scopeInput>, AgreementDetail> {
  return useHuvelaCommand<ReturnType<typeof scopeInput>, AgreementDetail>('POST', `${BASE}/agreements/scope`);
}

type ClauseInput = ReturnType<typeof clauseVersionInput> & { agreementId: string; number: string; title: string; parameterKey: string | null };

export function useAddClause(): HuvelaCommand<ClauseInput, AgreementDetail> {
  return useHuvelaCommand<ClauseInput, AgreementDetail>('POST', `${BASE}/agreements/clauses`);
}

export function useDraftClauseVersion(): HuvelaCommand<ReturnType<typeof clauseVersionInput> & { clauseId: string }, AgreementDetail> {
  return useHuvelaCommand<ReturnType<typeof clauseVersionInput> & { clauseId: string }, AgreementDetail>('POST', `${BASE}/agreements/clause-versions`);
}

export function useApproveClauseVersion(): HuvelaCommand<{ versionId: string }, AgreementDetail> {
  return useHuvelaCommand<{ versionId: string }, AgreementDetail>('POST', `${BASE}/agreements/clause-versions/approve`);
}

export function useProposeApplicability(): HuvelaCommand<{ agreementId: string }, { proposed: readonly DecisionView[]; skipped: number }> {
  return useHuvelaCommand<{ agreementId: string }, { proposed: readonly DecisionView[]; skipped: number }>('POST', `${BASE}/applicability/propose`);
}

interface ConfirmInput {
  decisions: { decisionId: string; outcome: ApplicabilityOutcome; evidence: string | null }[];
}

export function useConfirmApplicability(): HuvelaCommand<ConfirmInput, readonly DecisionView[]> {
  return useHuvelaCommand<ConfirmInput, readonly DecisionView[]>('POST', `${BASE}/applicability/confirm`);
}
