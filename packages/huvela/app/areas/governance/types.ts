/**
 * The responses of the governance routes, as the screens read them (client code never imports
 * server types, ADR 0010; these mirror `server/areas/governance`). Ids, instants and dates are strings.
 */
import type { ListPage } from '../../kernel/screens';

export const REQUEST_RIGHTS = [
  'confirmation', 'access', 'correction', 'anonymisation', 'portability', 'erasure', 'sharing_information', 'consent_information',
  'consent_revocation', 'opposition', 'automated_review',
] as const;
export type RequestRight = (typeof REQUEST_RIGHTS)[number];

export const REQUEST_CHANNELS = ['in_person', 'email', 'letter', 'phone', 'app', 'other'] as const;
export type RequestChannel = (typeof REQUEST_CHANNELS)[number];

export const REQUEST_OUTCOMES = ['fulfilled', 'partially_fulfilled', 'refused', 'withdrawn'] as const;
export type RequestOutcome = (typeof REQUEST_OUTCOMES)[number];

export const REQUEST_STATES = ['open', 'in_progress', 'closed'] as const;
export type RequestState = (typeof REQUEST_STATES)[number];
export const REQUEST_STANDINGS = ['overdue', 'due_soon', 'on_time', 'no_deadline', 'closed'] as const;
export type RequestStanding = (typeof REQUEST_STANDINGS)[number];

export const CONSENT_STATES = ['given', 'withdrawn', 'expired'] as const;
export const INCIDENT_STATES = ['open', 'assessed', 'closed'] as const;
export const HOLD_STATES = ['in_force', 'lifted'] as const;
export const DISPOSAL_BATCH_STATES = ['proposed', 'approved', 'executed'] as const;

export const DATA_CLASSES = [
  'directory', 'employment', 'personal_identity', 'compensation', 'payroll_financial', 'time', 'performance', 'recruitment', 'disciplinary',
  'health_occupational', 'health_clinical', 'protected', 'whistleblowing_identity',
] as const;
export type DataClass = (typeof DATA_CLASSES)[number];

/** How a legal deadline was found. */
export interface Deadline {
  readonly dueOn: string;
  readonly legalEntityId: string;
  readonly source: string;
  readonly awaitingValidation: boolean;
  readonly note: string | null;
  readonly rule: { readonly amount: number; readonly unit: 'calendar_days' | 'business_days' };
}

export interface RequestRow {
  readonly id: string;
  readonly protocol: string;
  readonly personId: string;
  readonly personName: string | null;
  readonly legalEntityId: string;
  readonly legalEntityIds: readonly string[];
  readonly right: RequestRight;
  readonly channel: RequestChannel;
  readonly receivedOn: string;
  readonly details: string | null;
  readonly state: RequestState;
  readonly standing: RequestStanding;
  readonly dueOn: string | null;
  readonly daysLeft: number | null;
  readonly deadline: Deadline | null;
  readonly exportId: string | null;
  readonly exportedAt: string | null;
  readonly outcome: RequestOutcome | null;
  readonly answer: string | null;
  readonly closedAt: string | null;
  readonly closedByName: string | null;
  readonly registeredAt: string;
  readonly registeredByName: string | null;
  readonly version: number;
  readonly accessHidden: readonly string[];
}

/** `POST …/requests/[id]/export`: the request and what Huvela holds about the person. */
export interface RequestExport {
  readonly request: RequestRow;
  readonly export: { readonly id: string; readonly generatedAt: string } & Record<string, unknown>;
}

export interface ConsentRow {
  readonly id: string;
  readonly personId: string;
  readonly personName: string | null;
  readonly legalEntityId: string;
  readonly purpose: string;
  readonly purposeLabel: { readonly key: string | null; readonly labels: Readonly<Record<string, string>> };
  readonly means: 'acceptance' | 'recorded_by_staff' | 'guest_link' | 'public_form';
  readonly acceptanceId: string | null;
  readonly evidenceDocumentId: string | null;
  readonly givenBy: 'subject' | 'guardian';
  readonly guardianName: string | null;
  readonly givenAt: string;
  readonly expiresOn: string | null;
  readonly state: (typeof CONSENT_STATES)[number];
  readonly withdrawnAt: string | null;
  readonly withdrawalReason: string | null;
  readonly version: number;
}

/** `GET …/consents`: one page, with the purposes the viewer's consents name (for the filter). */
export interface ConsentPage extends ListPage<ConsentRow> {
  readonly purposes: readonly { readonly code: string; readonly label: ConsentRow['purposeLabel'] }[];
}

export interface ConsentProof {
  readonly id: string;
  readonly documentTitle: string | null;
  readonly legalEntityId: string;
  readonly acceptedAt: string;
}

export type IncidentDuty = 'authority' | 'subjects';
export type DutyStanding = 'done' | 'overdue' | 'due' | 'awaiting_assessment';

export interface IncidentRow {
  readonly id: string;
  readonly protocol: string;
  readonly legalEntityIds: readonly string[];
  readonly title: string;
  readonly description: string | null;
  readonly detectedAt: string;
  readonly awareOn: string;
  readonly dataClasses: readonly DataClass[];
  readonly subjectsAffected: number | null;
  readonly state: (typeof INCIDENT_STATES)[number];
  readonly relevantRisk: boolean | null;
  readonly assessment: string | null;
  readonly assessedAt: string | null;
  readonly assessedByName: string | null;
  readonly duties: readonly {
    readonly duty: IncidentDuty;
    readonly dueOn: string | null;
    readonly standing: DutyStanding;
    readonly notifiedOn: string | null;
    readonly deadline: Deadline | null;
  }[];
  readonly closedAt: string | null;
  readonly recordedAt: string;
  readonly recordedByName: string | null;
  readonly version: number;
}

export interface HoldRow {
  readonly id: string;
  readonly personId: string | null;
  readonly personName: string | null;
  readonly legalEntityId: string | null;
  readonly legalEntityName: string | null;
  readonly activity: string | null;
  readonly reason: string;
  readonly placedAt: string;
  readonly placedByName: string | null;
  readonly liftedAt: string | null;
  readonly liftReason: string | null;
  readonly inForce: boolean;
  readonly version: number;
}

export type DisposalOutcome = 'pending' | 'disposed' | 'held' | 'deferred' | 'no_handler';

export interface DisposalBatchRow {
  readonly id: string;
  readonly state: (typeof DISPOSAL_BATCH_STATES)[number];
  readonly proposedAt: string;
  readonly proposedBy: string | null;
  readonly proposedByName: string | null;
  readonly approvedAt: string | null;
  readonly approvedByName: string | null;
  readonly approvalReason: string | null;
  readonly executedAt: string | null;
  readonly awaitingValidation: boolean;
  readonly version: number;
  readonly items: readonly {
    readonly id: string;
    readonly activity: string;
    readonly personName: string | null;
    readonly legalEntityName: string | null;
    readonly dueOn: string;
    readonly awaitingValidation: boolean;
    readonly outcome: DisposalOutcome;
  }[];
}

export interface OverlayValue {
  readonly controller: string | null;
  readonly privacyOfficer: string | null;
  readonly recipients: readonly string[];
  readonly legalBasisNotes: string | null;
  readonly retentionMonths: number | null;
  readonly from: string;
}

export interface RegistryEntity {
  readonly legalEntityId: string;
  readonly legalEntityName: string;
  readonly legalBasisArticle: { readonly article: string; readonly sensitiveArticle: string | null; readonly awaitingValidation: boolean } | null;
  readonly legalMinimum: {
    readonly months: number;
    /** The pack's default period, used while the Organization chose none; `null`: none. */
    readonly defaultMonths: number | null;
    readonly countedFrom: string;
    readonly source: string;
    readonly awaitingValidation: boolean;
    readonly note: string | null;
  } | null;
  readonly overlay: OverlayValue | null;
  readonly overlayVersion: number;
  /** The period in force and whether someone confirmed it (ADR 0072). */
  readonly period: RetentionPeriod;
}

export interface RetentionPeriod {
  /** `max(minimum, organization ?? default ?? 0)`; `null`: retained without end. */
  readonly months: number | null;
  readonly defaultMonths: number | null;
  readonly organizationMonths: number | null;
  /** The pack proposes a default and nobody confirmed the period in force. */
  readonly awaitingConfirmation: boolean;
  readonly confirmation: { readonly months: number; readonly confirmedAt: string; readonly current: boolean } | null;
}

export interface RegistryActivity {
  readonly module: string;
  readonly activity: string;
  readonly purposeKey: string;
  readonly dataClasses: readonly DataClass[];
  readonly legalBasis: string;
  readonly retention: string;
  readonly exportable: boolean;
  readonly erasable: boolean;
  readonly legalEntities: readonly RegistryEntity[];
}

export interface Registry {
  readonly on: string;
  readonly activities: readonly RegistryActivity[];
}

/** `GET …/registry/activities`: one page, with the modules and legal bases its filters offer. */
export interface RegistryPage extends ListPage<RegistryActivity> {
  readonly on: string;
  readonly modules: readonly string[];
  readonly legalBases: readonly string[];
}

export interface StoredChange {
  readonly table: string;
  readonly id: string;
  readonly fields: readonly { readonly name: string; readonly from?: string | number | boolean | null; readonly to?: string | number | boolean | null }[];
}

export interface AuditRow {
  readonly id: string;
  readonly occurredAt: string;
  readonly actorKind: 'user' | 'machine' | 'unattributed';
  readonly actorId: string;
  readonly actsAsUserId: string | null;
  readonly actorLabel: string | null;
  readonly actorName: string | null;
  readonly action: string;
  readonly subjectKind: string;
  readonly subjectId: string;
  readonly personId: string | null;
  readonly personName: string | null;
  readonly reason: string | null;
  readonly operation: string;
  readonly correlationId: string;
  readonly changes: readonly StoredChange[];
}

export interface AccessLogRow {
  readonly id: string;
  readonly occurredAt: string;
  readonly actorKind: 'user' | 'machine';
  readonly actorId: string;
  readonly actorName: string | null;
  readonly grantId: string | null;
  readonly rule: string | null;
  readonly entryPoint: string;
  readonly access: (typeof ACCESS_KINDS)[number];
  readonly dataClass: DataClass;
  readonly subjectKind: string;
  readonly subjectCount: number;
  readonly personIds: readonly string[] | null;
  readonly personNames: readonly (string | null)[];
  readonly reason: string | null;
}

/** An actor the filters of a log viewer offer. */
export interface LogActor {
  readonly id: string;
  readonly kind: 'user' | 'machine' | 'unattributed';
  readonly name: string | null;
  readonly label: string | null;
}

export const ACCESS_KINDS = ['read', 'download', 'export', 'link_issued', 'aggregate'] as const;

export type ChainVerification
  = | { readonly valid: true; readonly checked: number; readonly head: { readonly sequence: number; readonly hash: string } }
    | { readonly valid: false; readonly sequence: number; readonly problem: 'entry_missing' | 'link_broken' | 'head_mismatch' | 'content_changed' };

/** `GET …/chain`: the verification and the instant it ran. */
export type ChainCheck = ChainVerification & { readonly verifiedAt: string };

export interface FailedDelivery {
  readonly deliveryId: string;
  readonly eventId: string;
  readonly type: string;
  readonly subscriber: string;
  readonly attempts: number;
  readonly lastError: string | null;
  readonly occurredAt: string;
  readonly failedAt: string | null;
}

export interface GovernanceOverview {
  readonly requests: { readonly open: number; readonly overdue: number };
  readonly incidents: { readonly open: number; readonly overdue: number };
  readonly holdsInForce: number | null;
  readonly batchesAwaitingApproval: number | null;
  readonly failedDeliveries: number | null;
}

export interface PersonMatch {
  readonly personId: string;
  readonly displayName: string;
}

/** The areas that refer a matter to the Ethics channel. */
export const ETHICS_SOURCES = ['services', 'intranet', 'climate', 'safety'] as const;
export type EthicsSource = (typeof ETHICS_SOURCES)[number];

export const REFERRAL_STATES = ['received', 'taken_up'] as const;
export type ReferralState = (typeof REFERRAL_STATES)[number];

/** The Ethics channel as its handlers set it. */
export interface EthicsChannel {
  readonly id: string;
  readonly address: string;
  readonly receiving: boolean;
  readonly updatedAt: string;
  readonly updatedByName: string | null;
  readonly version: number;
}

/** A row of the handlers' worklist: no text, no record id. */
export interface EthicsReferralRow {
  readonly id: string;
  readonly protocol: string;
  readonly sourceArea: EthicsSource;
  readonly hasRecord: boolean;
  readonly hasText: boolean;
  readonly reporterShared: boolean;
  readonly receivedAt: string;
  readonly state: ReferralState;
  readonly version: number;
}

/** One Ethics Referral as a handler opens it. */
export interface EthicsReferral extends EthicsReferralRow {
  readonly sourceRecord: { readonly kind: string; readonly id: string } | null;
  readonly text: string | null;
  readonly takenUpAt: string | null;
  readonly takenUpByName: string | null;
}
