/**
 * The shapes the `accounts` client group reads and sends, mirroring the routes under
 * `/api/huvela/ui/pay/accounts`, `/api/huvela/ui/pay/me/account` and
 * `/api/huvela/ui/pay/persons/[personId]/account` (client code never imports server code).
 */

export const REQUEST_STATES = ['pending', 'approved', 'refused', 'withdrawn'] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

/** One field of a payment scheme, as the server describes it, so the form is drawn from it. */
export interface SchemeField {
  readonly key: string;
  readonly kind: 'text' | 'digits' | 'code';
  readonly options?: readonly string[];
  readonly maxLength: number;
}

export interface SchemeDescription {
  readonly code: string;
  readonly labelKey: string;
  readonly fields: readonly SchemeField[];
}

export interface DestinationView {
  readonly relationshipId: string;
  readonly legalEntityId: string;
  readonly scheme: string | null;
  readonly masked: string | null;
  readonly from: string | null;
}

export interface AccountRequestView {
  readonly id: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly personName: string | null;
  readonly legalEntityId: string;
  readonly state: RequestState;
  readonly scheme: string | null;
  readonly masked: string | null;
  readonly effectiveFrom: string;
  readonly onBehalf: boolean;
  readonly note: string | null;
  readonly verificationNote: string | null;
  readonly requestedAt: string;
  readonly decidedAt: string | null;
  readonly waitingForYou: boolean;
  readonly yours: boolean;
  readonly version: number;
  readonly hidden: readonly string[];
}

export interface PaymentRelationship {
  readonly relationshipId: string;
  readonly legalEntityId: string;
  readonly legalEntityName: string;
  readonly destination: DestinationView | null;
  readonly schemes: readonly SchemeDescription[];
}

/** The account part of a page about one Person. */
export interface PaymentView {
  readonly relationships: readonly PaymentRelationship[];
  readonly requests: readonly AccountRequestView[];
}

/** The badge colour of a request's state; the label always goes with it. */
export function requestColor(state: RequestState): 'warning' | 'success' | 'neutral' | 'error' {
  if (state === 'pending') return 'warning';
  if (state === 'approved') return 'success';
  if (state === 'refused') return 'error';
  return 'neutral';
}

/** The copy key of a scheme's field: the pack's own keys for its schemes, the area's for the records-only ones. */
export function fieldKey(field: SchemeField): string {
  return `huvela.pay.accounts.fields.${field.key}`;
}
