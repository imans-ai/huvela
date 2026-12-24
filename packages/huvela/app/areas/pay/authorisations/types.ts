/**
 * The shapes the `authorisations` client group reads and sends, mirroring the routes under
 * `/api/huvela/ui/pay/authorisations` and `/api/huvela/ui/pay/oppositions` (client code never imports
 * server code, not even types).
 */

export const BASES = ['law', 'court_order', 'individual_authorisation', 'plan_adhesion', 'collective_clause', 'proven_advance', 'government_instruction'] as const;
export type Basis = (typeof BASES)[number];

export const LIMIT_KINDS = ['none', 'amount', 'rate', 'set_off_cap'] as const;
export type LimitKind = (typeof LIMIT_KINDS)[number];

export type AuthorisationState = 'active' | 'revoked' | 'opposed' | 'expired' | 'not_yet';

export const OPPOSITION_CHANNELS = ['in_person', 'letter', 'email', 'union', 'huvela', 'other'] as const;
export type OppositionChannel = (typeof OPPOSITION_CHANNELS)[number];

/**
 * What each basis needs besides its code, so a form asks only for it (the server checks the same
 * rules and names the field it refuses).
 */
export const BASIS_NEEDS: Readonly<Record<Basis, { readonly evidence: 'none' | 'document' | 'clause'; readonly reference: boolean; readonly payee: boolean; readonly limit: boolean }>> = {
  law: { evidence: 'none', reference: false, payee: false, limit: false },
  court_order: { evidence: 'document', reference: true, payee: true, limit: false },
  individual_authorisation: { evidence: 'document', reference: false, payee: false, limit: true },
  plan_adhesion: { evidence: 'document', reference: false, payee: false, limit: false },
  collective_clause: { evidence: 'clause', reference: false, payee: false, limit: false },
  proven_advance: { evidence: 'document', reference: false, payee: false, limit: true },
  government_instruction: { evidence: 'document', reference: true, payee: true, limit: false },
};

export interface AuthorisationView {
  readonly id: string;
  readonly relationshipId: string;
  readonly personId: string;
  /** Present on the list page. */
  readonly personName?: string | null;
  readonly legalEntityId: string;
  readonly basis: Basis | null;
  readonly state: AuthorisationState | null;
  readonly validFrom: string;
  readonly validUntil: string | null;
  readonly endedOn: string | null;
  readonly limitKind: LimitKind | null;
  readonly limitAmount: string | null;
  readonly limitRate: string | null;
  readonly runKinds: readonly string[];
  readonly evidenceDocumentId: string | null;
  readonly clauseVersionId: string | null;
  readonly reference: string | null;
  readonly note: string | null;
  readonly endReason: string | null;
  /** The third party it pays: its name and masked account, never the details. */
  readonly payee: { readonly name: string | null; readonly identifier: string | null; readonly masked: string | null } | null;
  readonly version: number;
  readonly hidden: readonly string[];
}

export interface OppositionView {
  readonly id: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly personName?: string | null;
  readonly legalEntityId: string;
  readonly agreementId: string;
  readonly clauseVersionId: string;
  readonly receivedOn: string | null;
  readonly channel: OppositionChannel | null;
  readonly note: string | null;
  readonly evidenceDocumentId: string | null;
  readonly withdrawnOn: string | null;
  readonly hidden: readonly string[];
}

/** The badge colour of an authorisation's state today; the label always goes with it. */
export function authorisationColor(state: AuthorisationState | null): 'success' | 'neutral' | 'warning' | 'info' {
  if (state === 'active') return 'success';
  if (state === 'opposed') return 'warning';
  if (state === 'not_yet') return 'info';
  return 'neutral';
}
