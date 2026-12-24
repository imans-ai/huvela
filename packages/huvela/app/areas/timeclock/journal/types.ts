/**
 * The response types of the `timeclock` journal routes, mirrored on the client (client code never
 * imports server types, ADR 0010). Instants and dates are their wire strings.
 */

export type PunchAnnotation
  = | 'outside_zone'
    | 'zone_unknown'
    | 'unknown_device'
    | 'clock_skew'
    | 'clock_untrusted'
    | 'status_not_active'
    | 'probable_duplicate'
    | 'device_zone_differs';

export interface ClassificationLabel {
  readonly code?: string;
  readonly labelKey: string;
  readonly formal: boolean;
  readonly receiptNoticeKey: string;
}

export interface ReceiptView {
  readonly journalId: string;
  readonly relationshipId: string | null;
  readonly recorder: {
    readonly id: string;
    readonly name: string;
    readonly kind: 'builtin' | 'external_device' | 'external_program';
    readonly classification: ClassificationLabel | null;
    readonly legalEntityName: string;
  };
  readonly sequence: number;
  readonly hash: string;
  readonly prevHash: string;
  readonly punchedAt: string;
  readonly recordedAt: string;
  readonly localDate: string;
  readonly localTime: string;
  readonly timeZone: string;
  readonly offsetSeconds: number;
  readonly collector: 'web' | 'mobile' | 'kiosk' | 'device' | 'desktop' | 'other' | null;
  readonly transport: 'direct' | 'offline_sync' | 'import' | 'integration' | null;
  readonly online: boolean;
  readonly declaredDirection: 'in' | 'out' | null;
  readonly annotations: readonly PunchAnnotation[];
  readonly hasEvidence: boolean;
  readonly worker: { readonly displayName: string | null; readonly registrationNumber: string | null };
  readonly employer: { readonly name: string; readonly taxId: string };
  readonly draft: boolean;
}

export interface MyTimeRelationship {
  readonly id: string;
  readonly legalEntityName: string;
  readonly registrationNumber: string | null;
  readonly timeZone: string;
  readonly localDate: string;
  readonly recorderClassification: ClassificationLabel | null;
  readonly methods: readonly ('web' | 'mobile' | 'kiosk' | 'import')[];
  readonly locationNotice: string | null;
  readonly asksLocation: boolean;
}

export interface MyTimeView {
  readonly linked: boolean;
  readonly serverNow: string;
  readonly canPunch: boolean;
  readonly relationships: readonly MyTimeRelationship[];
  readonly selectedId: string | null;
  readonly today: readonly ReceiptView[];
  readonly recent: readonly ReceiptView[];
  readonly olderBefore: string | null;
}

export interface PunchAlert {
  readonly code: string;
  readonly messageKey: string;
  readonly params: Readonly<Record<string, string | number>>;
}

export interface PunchResult {
  readonly receipt: ReceiptView;
  readonly alerts: readonly PunchAlert[];
  readonly replayed: boolean;
  readonly serverNow: string;
}

export interface PunchInput {
  readonly relationshipId?: string;
  readonly collector: 'web' | 'mobile';
  readonly idempotencyKey: string;
  readonly position?: { readonly latitude: number; readonly longitude: number; readonly accuracy: number | null } | null;
  readonly deviceClock?: string | null;
  readonly deviceZone?: string | null;
}

export interface ReceiptsPage {
  readonly items: readonly ReceiptView[];
  readonly nextBefore: string | null;
}
