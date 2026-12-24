/**
 * The shapes the Read Confirmation routes answer, mirrored for the client (ADR 0010: client code
 * never imports server types). Kept in step with `server/areas/intranet/announcements/`.
 */
import type { PersonLabel } from '../publications/types';

export type RequestState = 'pending' | 'confirmed' | 'not_applicable' | 'superseded';
export type AttestationState = 'standing' | 'disputed' | 'withdrawn';
export type AcceptanceState = 'accepted' | 'pending' | 'not_required';

/** The states of the Follow-up List, in the order the bar shows them. `pending` stands for the two split ones when the split is withheld. */
export const FOLLOW_UP_STATES = ['not_opened', 'opened_not_confirmed', 'pending', 'confirmed', 'told_in_person', 'not_applicable'] as const;
export type FollowUpState = (typeof FOLLOW_UP_STATES)[number];

export const FOLLOW_UP_QUALIFIERS = ['no_sign_in', 'kiosk_only', 'paused'] as const;
export type FollowUpQualifier = (typeof FOLLOW_UP_QUALIFIERS)[number];

export interface FollowUpRow {
  readonly state: FollowUpState;
  readonly qualifier: FollowUpQualifier | null;
}

/** What a card that leads to an open says about the reader's own request. */
export interface CardConfirmation {
  readonly state: RequestState;
  readonly dueOn: string;
  /** The notice stamped on the request: they see whether I opened and confirmed it (else only confirmed). */
  readonly shared: boolean;
  /** A Policy Document is linked: they also see whether I accepted it. */
  readonly policyLinked: boolean;
}

/** The reader's own request, as the full view shows it. */
export interface ReaderConfirmation {
  readonly requestId: string;
  readonly version: number;
  readonly state: RequestState;
  readonly dueOn: string;
  readonly shared: boolean;
  readonly versionNumber: number;
  readonly opened: boolean;
  /** Exactly what the manager and the publishing team see. */
  readonly asSeen: FollowUpRow;
  readonly attestation: { readonly id: string; readonly state: AttestationState; readonly heldOn: string } | null;
  readonly policy: { readonly id: string; readonly acceptance: AcceptanceState } | null;
  readonly workingTimeLine: boolean;
}

/** One line of the Home card "Needs your confirmation". */
export interface ConfirmationLine {
  readonly id: string;
  readonly title: string;
  readonly issuer: string | null;
  readonly dueOn: string;
  readonly shared: boolean;
  readonly policyLinked: boolean;
}

export interface MyConfirmationItem {
  readonly requestId: string;
  readonly publicationId: string;
  readonly title: string;
  readonly issuer: string | null;
  readonly state: RequestState;
  readonly dueOn: string;
  readonly shared: boolean;
  readonly confirmed: { readonly at: string; readonly method: string; readonly versionNumber: number } | null;
  readonly expired: boolean;
}

export interface MyAttestationItem {
  readonly id: string;
  readonly version: number;
  readonly publicationId: string;
  readonly title: string;
  readonly heldOn: string;
  readonly place: string | null;
  readonly state: AttestationState;
  readonly disputeText: string | null;
}

export interface MyConfirmationsView {
  readonly pending: readonly MyConfirmationItem[];
  readonly done: readonly MyConfirmationItem[];
  readonly attestations: readonly MyAttestationItem[];
}

export interface FollowUpPerson {
  readonly personId: string;
  readonly label: PersonLabel;
  readonly state: FollowUpState;
  readonly qualifier: FollowUpQualifier | null;
  readonly acceptance: AcceptanceState | null;
}

export interface FollowUpView {
  readonly publication: {
    readonly id: string;
    readonly title: string;
    readonly issuer: string | null;
    readonly versionNumber: number;
    readonly expired: boolean;
  };
  readonly audience: 'publishers' | 'manager';
  readonly detail: boolean;
  readonly policyLinked: boolean;
  readonly counts: Readonly<Record<FollowUpState, number>>;
  readonly people: readonly FollowUpPerson[];
  readonly canRemind: boolean;
}

export interface TeamAnnouncement {
  readonly id: string;
  readonly title: string;
  readonly issuer: string | null;
  readonly asked: number;
  readonly confirmed: number;
  readonly pending: number;
}

export interface TeamConfirmationsView {
  readonly announcements: readonly TeamAnnouncement[];
  readonly list: FollowUpView | null;
}

export interface ReadershipCounts {
  readonly addressed: number;
  readonly signIn: number;
  readonly opened: number | null;
  readonly confirmedPersonal: number;
  readonly confirmedKiosk: number;
  readonly attested: number;
  readonly pending: number;
  readonly notApplicable: number;
}

export const CHECKPOINTS = ['day_3', 'day_7', 'due', 'expiry'] as const;
export type Checkpoint = (typeof CHECKPOINTS)[number];
export type Dimension = 'legal_entity' | 'establishment' | 'unit';

export interface ReadershipView {
  readonly publication: { readonly id: string; readonly title: string; readonly confirmationRequired: boolean };
  readonly totals: ReadershipCounts;
  readonly checkpoints: readonly {
    readonly checkpoint: Checkpoint;
    readonly dimension: Dimension;
    readonly cells: readonly { readonly key: string; readonly counts: Omit<ReadershipCounts, 'opened'> & { readonly opened: number } | null }[];
  }[];
}

export interface PrintableNotice {
  readonly id: string;
  readonly title: string;
  readonly issuer: string | null;
  readonly publishedOn: string;
  readonly versionNumber: number;
  readonly locale: string;
  readonly bodyHtml: string;
  readonly shortPath: string;
}

export interface FollowUpSettingsView {
  readonly organization: { readonly shown: boolean; readonly version: number };
  readonly legalEntities: readonly {
    readonly id: string;
    readonly name: string;
    readonly shown: boolean;
    readonly forcedOff: boolean;
    readonly version: number;
  }[];
}

/** What an announcement asks of its readers, as the editor sends and reads it. */
export interface AnnouncementAsks {
  readonly confirmationRequired: boolean;
  readonly dueDays: number | null;
  readonly enrolment: 'due_date' | 'expiry';
  readonly commonArea: boolean;
  readonly policyId: string | null;
}

export interface AsksInput {
  readonly readConfirmation?: { readonly required: boolean; readonly dueDays?: number | null; readonly enrolment?: 'due_date' | 'expiry' | null } | null;
  readonly commonArea?: boolean | null;
  readonly policyId?: string | null;
}
