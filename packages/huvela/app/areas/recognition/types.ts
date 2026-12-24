/**
 * The shapes the `recognition` routes answer, as the screens read them (client code never imports
 * the server). They mirror `server/areas/recognition`.
 */
export const PREFERENCES = ['publicly', 'ask_me_first', 'only_to_me'] as const;
export type Preference = (typeof PREFERENCES)[number];

export const ANNIVERSARY_DISPLAYS = ['shown', 'hidden_number', 'off'] as const;
export type AnniversaryDisplay = (typeof ANNIVERSARY_DISPLAYS)[number];

export const CELEBRATION_SCOPES = ['unit', 'establishment', 'organization'] as const;
export type CelebrationScope = (typeof CELEBRATION_SCOPES)[number];

export const REPORT_REASONS = ['offensive', 'private_information', 'not_a_recognition', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export type RequestedAudience = 'public' | 'private';
export type Publication = 'removed' | 'public' | 'waiting' | 'private';
export type PartState = 'pending' | 'allowed' | 'private' | 'hidden' | 'awaiting_recipient';
export type Role = 'author' | 'recipient' | 'colleague';

export const MESSAGE_MIN = 20;
export const MESSAGE_MAX = 500;
export const MAX_RECIPIENTS = 10;

export interface PersonRef {
  readonly personId: string;
  /** `null` when a Visibility Restriction hides them from the viewer. */
  readonly name: string | null;
  readonly initials: string;
  readonly restricted: boolean;
}

export type Labels = Readonly<Record<string, string>>;

export interface CompanyValue {
  readonly code: string;
  readonly labels: Labels;
  readonly labelKey: string | null;
}

export interface RecognitionCard {
  readonly id: string;
  readonly givenAt: string;
  readonly author: PersonRef;
  readonly recipients: readonly PersonRef[];
  readonly value: CompanyValue | null;
  readonly message: string | null;
  readonly audience: RequestedAudience;
  readonly role: Role;
  readonly publication: Publication;
  readonly myPart: PartState | null;
  readonly state: 'active' | 'withdrawn' | 'hidden_by_moderator';
  readonly version: number;
}

export interface WallPage {
  readonly enabled: boolean;
  readonly items: readonly RecognitionCard[];
  readonly next: string | null;
  readonly options: {
    readonly values: readonly CompanyValue[];
    readonly units: readonly { readonly id: string; readonly name: string; readonly depth: number }[];
    readonly establishments: readonly { readonly id: string; readonly name: string }[];
  } | null;
  readonly viewerLinked: boolean;
}

export interface MinePage {
  readonly viewerLinked: boolean;
  readonly wallOn: boolean;
  readonly given: readonly RecognitionCard[];
  readonly received: readonly RecognitionCard[];
  readonly questions: readonly RecognitionCard[];
  readonly preference: {
    readonly show: Preference | null;
    readonly organizationDefault: Preference;
    readonly anniversary: AnniversaryDisplay;
    readonly version: number;
  } | null;
}

export type CelebrationKind = 'birthday' | 'work_anniversary';

export interface Celebration {
  readonly kind: CelebrationKind;
  readonly person: PersonRef;
  readonly on: string;
  readonly years: number | null;
}

export interface CelebrationsView {
  readonly from: string;
  readonly to: string;
  readonly items: readonly Celebration[];
}

export interface ReportedItem {
  readonly recognition: RecognitionCard;
  readonly reasons: readonly { readonly reason: ReportReason; readonly note: string | null; readonly reportedAt: string }[];
  readonly dueAt: string;
  readonly overdue: boolean;
}

export interface ModerationQueue {
  readonly reported: readonly ReportedItem[];
  readonly hidden: readonly { readonly id: string; readonly reason: string | null; readonly hiddenAt: string | null; readonly message: string | null }[];
}

export interface RecognitionSettings {
  readonly wallOn: boolean;
  readonly defaultPreference: Preference;
  readonly allowance: number;
  readonly celebrationScope: CelebrationScope;
  readonly version: number;
}

export interface RecognitionSettingsView extends RecognitionSettings {
  readonly months: readonly { readonly month: string; readonly total: number }[];
  readonly values: readonly { readonly code: string | null; readonly labels: Labels | null; readonly labelKey: string | null; readonly total: number }[];
  readonly notes: readonly {
    readonly country: string;
    readonly legalEntities: readonly string[];
    readonly birthday: { readonly basis: string; readonly noteKey: string };
    readonly workAnniversary: { readonly basis: string; readonly noteKey: string };
  }[];
}

export interface RecogniseInput {
  readonly recipientIds: readonly string[];
  readonly valueCode: string | null;
  readonly message: string;
  readonly audience: RequestedAudience;
}
