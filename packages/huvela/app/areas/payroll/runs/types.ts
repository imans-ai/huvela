/**
 * The shapes the payroll screens read and send, mirroring the server's views (client code imports
 * no server code, not even types).
 */
export const RUN_STATES = ['open', 'in_review', 'approved', 'handed_off', 'result_received', 'result_accepted', 'closed', 'cancelled'] as const;
export type RunState = (typeof RUN_STATES)[number];
export type PublicationState = 'not_started' | 'partial' | 'complete' | 'waived';
export type PaymentState = 'unknown' | 'partial' | 'confirmed' | 'waived';
export type DeadlineState = 'known' | 'unconfirmed' | 'none';

export interface RunRow {
  readonly id: string;
  readonly legalEntityId: string;
  readonly payScheduleId: string;
  readonly periodKey: string;
  readonly periodFrom: string;
  readonly periodTo: string;
  readonly cutOff: string;
  readonly paymentDate: string;
  readonly paymentDeadline: string | null;
  readonly paymentDeadlineStatus: DeadlineState;
  readonly runKind: string;
  readonly relationshipId: string | null;
  readonly state: RunState;
  readonly revision: number;
  readonly engagement: { readonly engagementId: string | null; readonly kind: 'external' | 'pack_engine' | 'none'; readonly processorName: string | null };
  readonly publication: PublicationState;
  readonly publicationReason: string | null;
  readonly payment: PaymentState;
  readonly paymentReason: string | null;
  readonly soleAuthority: boolean;
  readonly approvalCaseId: string | null;
  readonly submittedAt: string | null;
  readonly approvedAt: string | null;
  readonly handedOffAt: string | null;
  readonly resultReceivedAt: string | null;
  readonly resultAcceptedAt: string | null;
  readonly closedAt: string | null;
  readonly changedSinceSubmission: readonly string[];
  readonly version: number;
}

export interface RunBoardRow extends RunRow {
  readonly legalEntityName: string;
  readonly people: number;
  readonly blocking: number | null;
  readonly warnings: number | null;
  readonly next: string | null;
  readonly overdue: boolean;
}

export interface RunDetail extends RunRow {
  readonly legalEntityName: string;
  readonly payScheduleName: string;
  readonly runKindLabelKey: string | null;
  readonly individualPersonName: string | null;
  readonly set: {
    readonly id: string;
    readonly state: string;
    readonly collectedAt: string;
    readonly contentHash: string;
    readonly people: number;
    readonly lines: number;
    readonly sources: readonly { readonly id: string; readonly labelKey: string; readonly revision: string | null; readonly readiness: string; readonly reasonKey: string | null }[];
  } | null;
  readonly entries: number;
}

export interface RunKindRow {
  readonly code: string;
  readonly labelKey: string;
  readonly population: boolean;
}

export interface InputLine {
  readonly id: string;
  readonly elementId: string;
  readonly elementCode: string;
  readonly elementLabelKey: string | null;
  readonly elementNames: Readonly<Record<string, string>>;
  readonly source: string;
  readonly quantity: string | null;
  readonly unit: string | null;
  readonly from: string | null;
  readonly to: string | null;
  /** Absent when the viewer's Grant lacks `payroll_financial` (named in the view's `hidden`). */
  readonly amount?: string | null;
  readonly currency?: string | null;
  readonly referenceAmount?: string | null;
  readonly referenceCurrency?: string | null;
  readonly referenceUnit?: string | null;
  readonly derivationKind?: string;
  readonly entryId: string | null;
  readonly originPeriod: string | null;
}

export interface InputPerson {
  readonly relationshipId: string;
  readonly personId: string;
  readonly personName: string;
  readonly lines: readonly InputLine[];
}

export interface InputSetView {
  readonly runId: string;
  readonly setId: string | null;
  readonly setState: string | null;
  readonly people: readonly InputPerson[];
  readonly outsideAccess: number;
  readonly hidden: readonly string[];
}

export interface RunPersonView {
  readonly runId: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly personName: string;
  readonly lines: readonly InputLine[];
  readonly facts: readonly { readonly id: string; readonly source: string; readonly factType: string; readonly qualifier: string; readonly quantity: string | null; readonly unit: string | null; readonly from: string | null; readonly to: string | null }[];
  readonly previous: { readonly runId: string; readonly periodKey: string; readonly lines: readonly InputLine[] } | null;
  readonly entries: readonly { readonly id: string; readonly elementId: string; readonly quantity: string | null; readonly amount: string | null; readonly note: string | null; readonly createdBy: string }[];
  readonly hidden: readonly string[];
}

export interface FindingRow {
  readonly key: string;
  readonly checkId: string;
  readonly labelKey: string;
  readonly severity: 'block' | 'warn';
  readonly waivable: boolean;
  readonly blocking: boolean;
  readonly relationshipId: string | null;
  readonly personName: string | null;
  readonly restricted: boolean;
  readonly restrictedReview: boolean;
  readonly params: Readonly<Record<string, string | number>>;
  readonly waiver: { readonly by: string; readonly at: string; readonly soleAuthority: boolean } | null;
}

export interface FindingsView {
  readonly runId: string;
  readonly revision: number;
  readonly basis: 'live' | 'frozen' | 'none';
  readonly collectedAt: string | null;
  readonly findings: readonly FindingRow[];
  readonly blocking: number;
  readonly warnings: number;
}

export interface PackageRow {
  readonly id: string;
  readonly revision: number;
  readonly state: 'rendering' | 'ready';
  readonly contentHash: string;
  readonly supersedesHash: string | null;
  readonly fileSha256: string | null;
  readonly renderedAt: string | null;
  readonly dispatches: readonly { readonly id: string; readonly channel: string; readonly recipient: string; readonly at: string; readonly recordedBy: string; readonly onBehalfOf: string | null }[];
  readonly refused: boolean;
}

export interface RunPackagesView {
  readonly runId: string;
  readonly packages: readonly PackageRow[];
  readonly refusals: readonly { readonly id: string; readonly revision: number; readonly reason: string | null; readonly at: string; readonly recordedBy: string; readonly onBehalfOf: string | null }[];
}

/** A rendered package as the download route returns it. */
export interface PackageFile {
  readonly name: string;
  readonly html: string;
  readonly sha256: string;
}

export interface EngagementRow {
  readonly id: string;
  readonly legalEntityId: string;
  readonly kind: 'external' | 'pack_engine';
  readonly processorName: string;
  readonly runKinds: readonly string[] | null;
  readonly validFrom: string;
  readonly validUntil: string | null;
  readonly note: string | null;
  readonly codes: number;
  readonly version: number;
}

export interface ProcessorCodeRow {
  readonly id: string;
  readonly engagementId: string;
  readonly elementId: string;
  readonly code: string;
  readonly validFrom: string;
  readonly validUntil: string | null;
}

export interface MappingRow {
  readonly id: string | null;
  readonly legalEntityId: string;
  readonly factType: string;
  readonly factLabelKey: string | null;
  readonly qualifier: string;
  readonly elementId: string | null;
  readonly origin: 'organization' | 'default' | 'none';
  readonly version: number;
}

/** The element's name in the reader's locale, its copy key, or its code. */
export function elementName(line: { elementNames: Readonly<Record<string, string>>; elementLabelKey: string | null; elementCode: string }, locale: string, t: (key: string) => string): string {
  return line.elementNames[locale] ?? (line.elementLabelKey ? t(line.elementLabelKey) : null) ?? line.elementNames['pt-br'] ?? line.elementCode;
}
