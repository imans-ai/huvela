/**
 * What the Service Request routes answer, mirrored for the screens (client code never imports
 * `server/`).
 */

/** Text per data locale (`pt-br`, `en`, `es`). */
export type LocalizedText = Readonly<Partial<Record<string, string>>>;

export const FORM_ITEM_TYPES = ['text', 'single_choice', 'multi_choice'] as const;
export type FormItemType = (typeof FORM_ITEM_TYPES)[number];

export interface FormItem {
  readonly id: string;
  readonly type: FormItemType;
  readonly text: LocalizedText;
  readonly help?: LocalizedText;
  readonly required?: boolean;
  readonly maxLength?: number;
  readonly options?: readonly { readonly id: string; readonly text: LocalizedText }[];
  readonly otherParty?: boolean;
}

export type DeskOpener = 'self' | 'agent_on_behalf' | 'manager_on_behalf' | 'manager_about' | 'agent_only';

export type StoredAnswer = string | readonly string[];

export interface DraftView {
  readonly serviceKey: string;
  readonly relationshipId: string | null;
  readonly answers: Readonly<Record<string, StoredAnswer>>;
  readonly expiresAt: string;
  readonly version: number;
}

/** `GET /api/huvela/ui/services/forms/[key]`. */
export interface ServiceFormView {
  readonly key: string;
  readonly labels: LocalizedText;
  readonly summaries: LocalizedText;
  readonly restricted: boolean;
  readonly form: readonly FormItem[];
  readonly openers: readonly DeskOpener[];
  readonly relationships: readonly { readonly relationshipId: string; readonly legalEntityId: string }[];
  readonly draft: DraftView | null;
}

export interface SubmitInput {
  readonly serviceKey: string;
  readonly relationshipId?: string | null;
  readonly answers: Readonly<Record<string, StoredAnswer>>;
  readonly subjectRelationshipId?: string | null;
  readonly onBehalfOfRelationshipId?: string | null;
  readonly channel?: 'counter' | 'phone' | 'paper' | null;
}

export interface SubmitResult {
  readonly id: string;
  readonly protocol: string;
  readonly expectedBy: string | null;
  readonly state: DeskState;
}

export const REQUESTER_STATES = ['received', 'being_handled', 'waiting_for_you', 'resolved', 'closed', 'cancelled'] as const;
export type RequesterState = (typeof REQUESTER_STATES)[number];

export const DESK_STATES = ['open', 'waiting_requester', 'on_hold', 'resolved', 'closed', 'cancelled'] as const;
export type DeskState = (typeof DESK_STATES)[number];

export type HoldReason = 'opinion' | 'third_party' | 'approval' | 'scheduled';
export const AGENT_HOLD_REASONS = ['third_party', 'scheduled'] as const;
export type ResolutionCode = 'answered' | 'done' | 'declined' | 'referred' | 'duplicate';
export const AGENT_RESOLUTION_CODES = ['answered', 'done', 'declined', 'referred'] as const;
export type RequestOrigin = 'portal' | 'counter' | 'phone' | 'paper' | 'manager' | 'kiosk';
export const ASSISTED_CHANNELS = ['counter', 'phone', 'paper'] as const;
export type AssistedChannel = (typeof ASSISTED_CHANNELS)[number];
export const RECORDED_METHODS = ['in_person', 'phone', 'printed'] as const;
export type DeliveryMethod = 'in_app' | (typeof RECORDED_METHODS)[number];
export const DELIVERY_OUTCOMES = ['delivered', 'attempted'] as const;
export type DeliveryOutcome = (typeof DELIVERY_OUTCOMES)[number];

export interface AnswerView {
  readonly id: string;
  readonly type: FormItemType;
  readonly text: LocalizedText;
  readonly options: readonly { readonly id: string; readonly text: LocalizedText }[];
  readonly answer: StoredAnswer | null;
  readonly otherParty: boolean;
}

export interface MessageView {
  readonly relatedRequest?: { readonly href: string; readonly protocol: string };
  readonly id: string;
  readonly kind: 'reply' | 'internal_note';
  readonly authorKind: 'requester' | 'agent' | 'system';
  readonly authorName: string | null;
  readonly onBehalfByName: string | null;
  /** A system Message's body is a copy key. */
  readonly body: string;
  readonly asks: boolean;
  readonly postedAt: string;
}

/** `GET /api/huvela/ui/services/my-requests/[id]`. */
export interface MyRequestDetail {
  readonly expectedBy: string | null;
  readonly stillWorking: boolean;
  readonly updatedAt: string;
  readonly reopenUntil: string | null;
  readonly reopenThrough: string | null;
  readonly canReopen: boolean;
  readonly canRate: boolean;
  readonly canFollowUp: boolean;
  readonly followUpOf: string | null;
  readonly id: string;
  readonly protocol: string;
  readonly serviceKey: string;
  readonly labels: LocalizedText;
  readonly restricted: boolean;
  readonly state: RequesterState;
  readonly aboutYou: boolean;
  readonly submittedAt: string;
  readonly resolvedAt: string | null;
  readonly answers: readonly AnswerView[];
  readonly messages: readonly MessageView[];
  readonly canReply: boolean;
  readonly canCancel: boolean;
  readonly version: number;
}

export interface DeliveryView {
  readonly method: DeliveryMethod;
  readonly outcome: DeliveryOutcome;
  readonly recordedAt: string;
  readonly recordedByName: string | null;
}

export interface DeskMessageView extends MessageView {
  readonly deliveries: readonly DeliveryView[];
  readonly toTell: boolean;
}

export interface PartyView {
  readonly personId: string;
  readonly relationshipId: string | null;
  readonly name: string;
}

/** `GET /api/huvela/ui/services/desk/requests/[id]`. */
export interface DeskRequestDetail {
  readonly priority: 'normal' | 'urgent';
  readonly targetStatus: 'due_today' | 'overdue' | null;
  readonly firstResponseDueOn: string | null;
  readonly resolutionDueOn: string | null;
  readonly rating: { readonly value: 'satisfied' | 'not_satisfied'; readonly comment: string | null } | null;
  readonly id: string;
  readonly protocol: string;
  readonly serviceKey: string;
  readonly labels: LocalizedText;
  readonly versionNumber: number;
  readonly desk: { readonly key: string; readonly name: string };
  readonly state: DeskState;
  readonly holdReason: HoldReason | null;
  readonly resolutionCode: ResolutionCode | null;
  readonly newMessage: boolean;
  readonly origin: RequestOrigin;
  readonly dataClass: string;
  readonly restricted: boolean;
  readonly requester: PartyView;
  readonly subject: PartyView | null;
  readonly openedBy: PartyView | null;
  readonly requesterSignsIn: boolean;
  readonly approvalCaseId: string | null;
  /** The Desk Agent working on it. */
  readonly assignee: PartyView | null;
  /** Nobody on the Desk could read it when it arrived, and nobody has taken it since. */
  readonly uncovered: boolean;
  readonly canClaim: boolean;
  /** The viewer is a Desk Lead of its Desk and may give it to one of `assignees`. */
  readonly canAssign: boolean;
  readonly assignees: readonly PartyView[];
  readonly submittedAt: string;
  readonly resolvedAt: string | null;
  readonly answers: readonly AnswerView[];
  readonly messages: readonly DeskMessageView[];
  readonly events: readonly { readonly kind: string; readonly at: string; readonly actorName: string | null; readonly toState: DeskState; readonly holdReason: HoldReason | null }[];
  readonly version: number;
}

export const DESK_LIST_VIEWS = ['open', 'to_tell'] as const;
export type DeskListView = (typeof DESK_LIST_VIEWS)[number];

export interface DeskRequestRow {
  readonly id: string;
  readonly protocol: string;
  readonly labels: LocalizedText;
  readonly restricted: boolean;
  readonly state: DeskState;
  readonly holdReason: HoldReason | null;
  readonly newMessage: boolean;
  readonly requesterName: string;
  readonly deskName: string;
  readonly origin: RequestOrigin;
  readonly toTell: number;
  readonly submittedAt: string;
  readonly updatedAt: string;
}

/** `GET /api/huvela/ui/services/desk/requests`. */
export interface DeskRequestList {
  readonly view: DeskListView;
  readonly items: readonly DeskRequestRow[];
}

export interface IntakeServiceView {
  readonly key: string;
  readonly labels: LocalizedText;
  readonly restricted: boolean;
  readonly form: readonly FormItem[];
}

export interface RequestResult {
  readonly id: string;
  readonly state: DeskState;
  readonly version: number;
}
