/**
 * The hiring group's response shapes, mirroring the routes of `/api/huvela/ui/journeys/hiring`
 * (client code never imports server code), and the pure helpers its screens share.
 */
import type { Stage } from '../../../kernel/visual';

export const CASE_STATES = ['drafting', 'collecting', 'in_review', 'ready', 'formalized', 'cancelled'] as const;
export type CaseState = (typeof CASE_STATES)[number];

export type SectionState = 'needed' | 'on_file' | 'submitted' | 'returned' | 'accepted';
export type ParticipantState = 'your_action' | 'under_review' | 'accepted' | 'waiting_on_employer';
export type ClearanceState = 'cleared' | 'not_cleared';
export type KitState = 'pending' | 'complete' | 'superseded' | 'void';
export type ClearanceTopic = 'formalization' | 'contract' | 'exam' | 'filing' | 'schedule' | 'other';

export interface CollectionField {
  readonly key: string;
  readonly labelKey: string;
  readonly type: 'text' | 'email' | 'phone' | 'date' | 'country' | 'choice';
  readonly required: boolean;
  readonly options?: readonly string[];
  readonly max?: number;
}

export interface SectionView {
  readonly key: string;
  readonly owner: string;
  readonly labelKey: string;
  readonly fields: readonly CollectionField[];
  readonly state: SectionState;
  readonly participantState: ParticipantState;
  readonly revision: number;
  readonly enteredBy: 'subject' | 'staff' | null;
  readonly submittedAt: string | null;
  readonly reviewedAt: string | null;
  readonly returnReason: string | null;
  readonly values: Readonly<Record<string, string | null>> | null;
  readonly valuesHidden: boolean;
  readonly version: number;
}

export interface SignerEntry {
  readonly id: string;
  readonly role: string;
  readonly personId: string | null;
  readonly state: string;
  readonly means: string | null;
  readonly requestId: string | null;
}

export interface KitDocumentView {
  readonly id: string;
  readonly itemKey: string;
  readonly labelKey: string;
  readonly documentType: string;
  readonly state: KitState;
  readonly documentId: string | null;
  readonly versionId: string | null;
  readonly method: 'in_app' | 'on_paper' | null;
  readonly signedOn: string | null;
  readonly signers: readonly SignerEntry[];
  readonly version: number;
}

export interface ClearanceReason {
  readonly code: string;
  readonly topic: ClearanceTopic;
  readonly labelKey: string;
}

export interface ClearanceView {
  readonly relationshipId: string;
  readonly date: string;
  readonly start: string;
  readonly state: ClearanceState;
  readonly reasons: readonly ClearanceReason[] | null;
  readonly hidden?: number;
}

export interface CaseSummary {
  readonly id: string;
  readonly personId: string;
  readonly personName: string | null;
  readonly relationshipId: string | null;
  readonly legalEntityId: string | null;
  readonly kind: string | null;
  readonly source: 'manual' | 'offer' | 'rehire' | 'conversion';
  readonly state: CaseState;
  readonly start: string | null;
  readonly originalStart: string | null;
  readonly progress: { readonly asked: number; readonly done: number; readonly returned: number };
  readonly cleared: ClearanceState | null;
  readonly formalizedAt: string | null;
  readonly cancelledAt: string | null;
  readonly version: number;
}

export interface RequestEntry {
  readonly id: string;
  readonly type: string;
  readonly state: 'open' | 'submitted' | 'fulfilled' | 'cancelled';
  readonly dueOn: string;
  readonly overdue: boolean;
  readonly version: number;
}

export interface HiringCaseView extends CaseSummary {
  readonly sections: readonly SectionView[];
  readonly kit: readonly KitDocumentView[];
  readonly kitMissing: number;
  readonly clearance: ClearanceView | null;
  readonly requests: readonly RequestEntry[];
  readonly onboardingJourneyId: string | null;
  readonly hiringManagerName: string | null;
  readonly participation: 'assisted' | 'linked_user';
  readonly cancelReason: string | null;
  readonly may: { readonly manage: boolean; readonly formalize: boolean };
}

export interface HiringParticipant {
  readonly caseId: string;
  readonly personId: string;
  readonly capabilities: readonly string[];
}

export interface MyKitDocument extends KitDocumentView {
  readonly myRequestId: string | null;
}

export interface MyHiringView {
  readonly participant: HiringParticipant | null;
  readonly state: CaseState | null;
  readonly start: string | null;
  readonly sections: readonly SectionView[];
  readonly kit: readonly MyKitDocument[];
  readonly requests: readonly RequestEntry[];
  readonly clearance: ClearanceView | null;
}

export interface SectionChanged {
  readonly caseId: string;
  readonly section: string;
  readonly state: SectionState;
  readonly caseState: CaseState;
  readonly version: number;
}

export interface CaseChanged {
  readonly caseId: string;
  readonly state: CaseState;
  readonly version: number;
}

/** Who fills the collection on this screen: the hire, or HR entering it for them. */
export type CollectionMode = 'participant' | 'staff';

const STAGE_OF: Readonly<Record<SectionState, Stage['state']>> = {
  needed: 'current',
  returned: 'returned',
  submitted: 'waiting',
  accepted: 'done',
  on_file: 'done',
};

/** The sections as the stages of a path: done, the hire's action, returned, or waiting for review. */
export function sectionStages(sections: readonly SectionView[], label: (key: string) => string, stateLabel: (section: SectionView) => string): Stage[] {
  return sections.map(section => ({ id: section.key, label: label(section.labelKey), state: STAGE_OF[section.state], stateLabel: stateLabel(section) }));
}

/** How many sections still need the hire's action. */
export const actionsLeft = (sections: readonly SectionView[]): number => sections.filter(section => section.participantState === 'your_action').length;

/** The values a form starts from: what waits for review, or empty fields. */
export function startingValues(section: SectionView): Record<string, string> {
  return Object.fromEntries(section.fields.map(field => [field.key, section.values?.[field.key] ?? '']));
}

/** The values a form sends: every field, an empty one as nothing. */
export function sentValues(section: SectionView, state: Readonly<Record<string, string>>): Record<string, string | null> {
  return Object.fromEntries(section.fields.map((field) => {
    const value = (state[field.key] ?? '').trim();
    return [field.key, value === '' ? null : value];
  }));
}

export const CASE_STATE_COLORS: Readonly<Record<CaseState, 'info' | 'warning' | 'success' | 'neutral' | 'primary'>> = {
  drafting: 'neutral',
  collecting: 'info',
  in_review: 'warning',
  ready: 'primary',
  formalized: 'success',
  cancelled: 'neutral',
};
