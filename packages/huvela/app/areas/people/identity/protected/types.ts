/**
 * The responses of the `identity/protected` routes, as the screens read them (client code never
 * imports server types, ADR 0010), and the pure helpers the screens share. No Nuxt, no Vue runtime.
 */

export const PROTECTED_TAB = 'identity-protected.statutory';

export type DeclarationAnswer = 'value' | 'declined';
export type DeclarationSource = 'self' | 'transcribed';
export type QuotaStatus = 'pending' | 'eligible' | 'not_eligible' | 'expired';
export type QuotaBasis = 'certified_disability' | 'rehabilitated';
export type SelfIdentificationQuestion = 'gender_identity' | 'sexual_orientation' | 'race' | 'disability';

export interface Declaration {
  readonly id: string;
  readonly field: string;
  readonly answer: DeclarationAnswer;
  readonly value: string | null;
  readonly officialCode: string | null;
  readonly source: DeclarationSource;
  readonly declaredOn: string;
  readonly recordedAt: string;
  readonly supersededAt: string | null;
  readonly version: number;
}

export interface DeclarationFieldView {
  readonly code: string;
  readonly labelKey: string;
  readonly codes: readonly { readonly code: string; readonly labelKey: string }[];
  readonly current: Declaration | null;
  readonly history: readonly Declaration[];
}

export interface EntityDeclarations {
  readonly legalEntityId: string;
  readonly legalEntityName: string;
  readonly pack: string;
  readonly recordsOnly: boolean;
  readonly fields: readonly DeclarationFieldView[];
}

export interface QuotaEligibility {
  readonly id: string;
  readonly legalEntityId: string;
  readonly quota: 'disability';
  readonly recordedStatus: QuotaStatus;
  readonly status: QuotaStatus;
  readonly expiring: boolean;
  readonly basis: QuotaBasis | null;
  readonly source: 'quota_assessment' | 'transcribed' | null;
  readonly verification: 'verified' | 'unverified' | null;
  readonly assessorPersonId: string | null;
  readonly assessorName: string | null;
  readonly assessorCouncil: string | null;
  readonly assessorRegistration: string | null;
  readonly assessedOn: string;
  readonly validUntil: string | null;
  readonly evidenceDocumentId: string | null;
  readonly supersededAt: string | null;
  readonly version: number;
}

/** `GET …/persons/[personId]/protected`. */
export interface ProtectedRecord {
  readonly personId: string;
  readonly on: string;
  readonly declarations: readonly EntityDeclarations[];
  readonly quotas: readonly QuotaEligibility[];
  readonly options: { readonly sources: readonly DeclarationSource[]; readonly statuses: readonly QuotaStatus[]; readonly bases: readonly QuotaBasis[] };
}

export type AnswerState
  = | { readonly state: 'not_asked' }
    | { readonly state: 'declined' }
    | { readonly state: 'value'; readonly value: string };

export interface SelfIdentificationItem {
  readonly question: SelfIdentificationQuestion;
  readonly answer: AnswerState;
  readonly options: readonly string[];
  readonly answeredAt: string | null;
}

/** `GET …/me/self-identification`. */
export interface SelfIdentification {
  readonly items: readonly SelfIdentificationItem[];
  readonly withdrawnAt: string | null;
  readonly version: number;
}

export const QUOTA_COLORS: Readonly<Record<QuotaStatus, 'neutral' | 'info' | 'success' | 'warning' | 'error'>> = {
  pending: 'info',
  eligible: 'success',
  not_eligible: 'neutral',
  expired: 'warning',
};

/** The determination in force at each Legal Entity (the superseded ones are history). */
export function currentQuotas(quotas: readonly QuotaEligibility[]): QuotaEligibility[] {
  return quotas.filter(item => item.supersededAt === null);
}
