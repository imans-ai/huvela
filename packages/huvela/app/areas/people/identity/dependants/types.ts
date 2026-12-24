/**
 * The responses of the `identity/dependants` routes, as the screens read them (client code never
 * imports server types, ADR 0010), and the pure helpers the screens share. No Nuxt, no Vue runtime.
 */

export const DEPENDANTS_TAB = 'identity-dependants.dependants';
export const EVIDENCE_DUE = 'identity-dependants.evidence_due';
export const DISPOSAL_PROPOSED = 'identity-dependants.disposal';

export type ProposalState = 'proposed' | 'returned' | 'active' | 'rejected' | 'withdrawn';
export type DesignationState = ProposalState | 'cancelled';
export type DesignationScope = 'legal_entity' | 'relationship';
export type EvidenceStatus = 'none_owed' | 'held' | 'due_soon' | 'overdue';
export type ValidityOn = 'not_yet' | 'in_force' | 'ended';

export interface Designation {
  readonly id: string;
  readonly dependantId: string;
  readonly purpose: string;
  readonly purposeLabelKey: string;
  readonly scope: DesignationScope;
  readonly legalEntityId: string;
  readonly relationshipId: string | null;
  readonly validFrom: string;
  readonly validTo: string | null;
  readonly validity: ValidityOn;
  readonly state: DesignationState;
  readonly data?: Readonly<Record<string, string>>;
  readonly evidence: readonly string[];
  readonly evidenceDueOn: string | null;
  readonly evidenceStatus: EvidenceStatus;
  readonly approvalCaseId: string | null;
  readonly version: number;
}

export type DisposalProposal
  = | { readonly state: 'kept' }
    | { readonly state: 'pending' | 'proposed'; readonly undesignatedSince: string; readonly proposedOn: string };

export interface Dependant {
  readonly id: string;
  readonly personId: string;
  readonly name: string;
  readonly birthDate: string | null;
  readonly relation: string;
  readonly relationLabelKey: string;
  readonly identifier: { readonly scheme: string; readonly country: string; readonly value: string } | null;
  readonly linkedPersonId: string | null;
  readonly minor: boolean;
  readonly state: ProposalState;
  readonly proposedBySelf: boolean;
  readonly approvalCaseId: string | null;
  readonly version: number;
  readonly designations: readonly Designation[];
  readonly disposal: DisposalProposal;
}

export interface PurposeField {
  readonly code: string;
  readonly labelKey: string;
  readonly type: 'text' | 'date' | 'code';
  readonly required: boolean;
  readonly codes: readonly { readonly code: string; readonly labelKey: string }[];
}

export interface PurposeOption {
  readonly key: string;
  readonly labelKey: string;
  readonly relations: readonly string[];
  readonly fields: readonly PurposeField[];
  readonly evidenceRequired: boolean;
}

export interface ScopeOption {
  readonly relationshipId: string;
  readonly legalEntityId: string;
  readonly legalEntityName: string;
  readonly registrationNumber: string | null;
  readonly start: string;
  readonly end: string | null;
}

/** `GET …/persons/[personId]/dependants` and `GET …/me/dependants`. */
export interface Dependants {
  readonly personId: string;
  readonly on: string;
  readonly items: readonly Dependant[];
  readonly relations: readonly { readonly code: string; readonly labelKey: string }[];
  readonly purposes: readonly PurposeOption[];
  readonly pack: string;
  readonly scopes: readonly ScopeOption[];
}

export interface DesignationWarning {
  readonly code: 'exclusive_purpose_claimed';
  readonly i18nKey: string;
  readonly count: number;
}

export interface DesignationResult {
  readonly designation: Designation;
  readonly warnings: readonly DesignationWarning[];
}

/** Who acts on the screen: HR on a Person Record, or the person on their own record. */
export type DependantsMode = 'hr' | 'self';

export const STATE_COLORS: Readonly<Record<DesignationState, 'neutral' | 'info' | 'success' | 'warning' | 'error'>> = {
  proposed: 'info',
  returned: 'warning',
  active: 'success',
  rejected: 'error',
  withdrawn: 'neutral',
  cancelled: 'neutral',
};

export const EVIDENCE_COLORS: Readonly<Record<EvidenceStatus, 'neutral' | 'info' | 'success' | 'warning' | 'error'>> = {
  none_owed: 'neutral',
  held: 'success',
  due_soon: 'warning',
  overdue: 'error',
};

/** Whether a record still waits for a decision the person may change or withdraw. */
export const isWaiting = (state: DesignationState): boolean => state === 'proposed' || state === 'returned';

/** The Designations worth listing: applied ones and waiting proposals, newest start first. */
export function listedDesignations(designations: readonly Designation[]): Designation[] {
  return designations.filter(item => item.state !== 'withdrawn').sort((a, b) => (a.validFrom < b.validFrom ? 1 : a.validFrom > b.validFrom ? -1 : 0));
}

/** An action of the Dependants panel that needs a slideover (`DependantActionForm`). */
export type DependantAction = 'end' | 'cancel' | 'dispose' | 'withdraw_dependant' | 'withdraw_designation';
