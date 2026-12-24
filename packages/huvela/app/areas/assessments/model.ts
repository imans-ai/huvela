/**
 * The shapes the `assessments` screens read (mirroring the area's routes; client code never
 * imports the server) and the pure helpers they share. No Nuxt or Vue runtime import: tested by
 * Vitest under `test/client/`.
 */

export type LocalizedText = Readonly<Record<string, string>>;

export type ApplicationState = 'offered' | 'accepted' | 'declined' | 'expired' | 'in_progress' | 'completed' | 'deleted';
export type ResultState = 'awaiting_feedback' | 'available' | 'deleted';
export type ShareState = 'active' | 'expired' | 'revoked' | 'result_deleted' | 'manager_changed';
export type FeedbackMode = 'in_person' | 'remote';
export type CompletionBucket = 'under_25' | '25_to_50' | '50_to_75' | '75_or_more';

export interface CatalogueEntry {
  readonly instrumentId: string;
  readonly name: LocalizedText;
  readonly purpose: LocalizedText;
  readonly credit: LocalizedText;
  readonly minutes: number;
  readonly mode: 'self_administered' | 'supervised';
  readonly feedback: 'optional' | 'required';
  readonly locales: readonly string[];
  readonly refusal: string | null;
  readonly retakeOpensOn: string | null;
  readonly openApplicationId: string | null;
}

export interface MyApplication {
  readonly id: string;
  readonly instrumentId: string;
  readonly name: LocalizedText;
  readonly state: ApplicationState;
  readonly version: number;
  readonly locale: string | null;
  readonly offered: boolean;
  readonly expiresOn: string | null;
  readonly supervised: boolean;
  readonly completedAt: string | null;
  readonly result: { readonly id: string; readonly state: ResultState; readonly origin: 'computed' | 'external'; readonly validUntil: string; readonly old: boolean } | null;
}

export interface NoticeView {
  readonly locale: string;
  readonly paragraphs: readonly string[];
  readonly hash: string;
}

export interface ApplicationToAnswer {
  readonly id: string;
  readonly state: ApplicationState;
  readonly version: number;
  readonly locale: string;
  readonly name: string;
  readonly instructions: string;
  readonly disclaimer: string;
  readonly scale: readonly string[];
  readonly items: readonly { readonly id: string; readonly text: string }[];
  readonly draft: { readonly answers: Readonly<Record<string, unknown>>; readonly version: number } | null;
}

export interface FactorLine {
  readonly code: string;
  readonly name: LocalizedText;
  readonly lowPole: LocalizedText;
  readonly highPole: LocalizedText;
  readonly score: number;
  readonly position: number;
  readonly sentence: LocalizedText;
}

export interface ResultFacts {
  readonly id: string;
  readonly origin: 'computed' | 'external';
  readonly state: ResultState;
  readonly name: LocalizedText;
  readonly credit: LocalizedText;
  readonly disclaimer: LocalizedText;
  readonly completedOn: string;
  readonly validUntil: string;
  readonly old: boolean;
  readonly supervised: boolean;
  readonly notATest: boolean;
  readonly factors: readonly FactorLine[];
  readonly summary: string | null;
  readonly reportDocumentId: string | null;
}

export interface ShareView {
  readonly id: string;
  readonly recipientName: string;
  readonly toManager: boolean;
  readonly startsOn: string;
  readonly expiresOn: string;
  readonly state: ShareState;
  readonly version: number;
  readonly views: readonly string[];
}

export interface MyResultView extends ResultFacts {
  readonly applicationId: string;
  readonly version: number;
  readonly locale: string | null;
  readonly answers: readonly { readonly id: string; readonly text: string; readonly answer: string | null }[];
  readonly shares: readonly ShareView[];
  readonly feedbackSessions: readonly { readonly heldOn: string; readonly mode: FeedbackMode }[];
  readonly reflection: { readonly text: string; readonly version: number } | null;
}

export interface SharedWithMe {
  readonly shareId: string;
  readonly sharerName: string;
  readonly name: LocalizedText;
  readonly completedOn: string;
  readonly expiresOn: string;
  readonly toManager: boolean;
}

export interface SharedResultView extends ResultFacts {
  readonly shareId: string;
  readonly sharerName: string;
  readonly expiresOn: string;
}

export interface InstrumentView {
  readonly id: string;
  readonly code: string;
  readonly origin: 'shipped' | 'organization' | 'external_result';
  readonly state: 'draft' | 'available' | 'suspended' | 'retired';
  readonly version: number;
  readonly latest: {
    readonly id: string;
    readonly number: number;
    readonly name: LocalizedText;
    readonly purpose: LocalizedText;
    readonly credit: LocalizedText;
    readonly locales: readonly { readonly locale: string; readonly status: 'source' | 'translated' }[];
    readonly conditions: { readonly minutes: number; readonly mode: 'self_administered' | 'supervised'; readonly minimumAge: number };
    readonly feedback: 'optional' | 'required';
    readonly validityMonths: number;
    readonly retakeMonths: number;
    readonly allowedUses: readonly string[];
    readonly items: number;
    readonly factors: readonly { readonly code: string; readonly name: LocalizedText }[];
    readonly rights: { readonly basis: string; readonly validUntil: string | null };
  };
  readonly availableNumber: number | null;
  readonly gates: {
    readonly rights: 'recorded' | 'missing' | 'licence_expired';
    readonly offeredLocales: readonly string[];
    readonly reviews: readonly { readonly locale: string; readonly reviewedOn: string; readonly demo: boolean }[];
    readonly classifications: readonly { readonly country: string; readonly status: string; readonly reference: string | null; readonly demo: boolean }[];
  };
}

export type CampaignTotals
  = | { readonly shown: true; readonly invited: number; readonly completion: CompletionBucket }
    | { readonly shown: false; readonly minimum: number };

export interface CampaignView {
  readonly id: string;
  readonly instrumentId: string;
  readonly name: LocalizedText;
  readonly offeredAt: string;
  readonly totals: CampaignTotals;
}

export interface ProfessionalView {
  readonly id: string;
  readonly personId: string;
  readonly name: string;
  readonly council: string;
  readonly region: string;
  readonly number: string;
  readonly verifiedOn: string;
  readonly active: boolean;
}

export interface WorklistEntry {
  readonly applicationId: string;
  readonly personName: string;
  readonly name: LocalizedText;
  readonly state: ApplicationState;
  readonly resultId: string | null;
  readonly resultState: ResultState | null;
  readonly feedbackSessions: number;
  readonly completedAt: string | null;
}

/** A text in the reader's locale, else in `fallback`, else English, else any. */
export function localized(text: LocalizedText | null | undefined, locale: string, fallback?: string | null): string {
  if (!text) return '';
  const lower = locale.toLowerCase();
  return text[lower] ?? (fallback ? text[fallback] : undefined) ?? text.en ?? Object.values(text)[0] ?? '';
}

/** Where a dot sits on a factor's line, as a CSS percentage kept clear of the line's ends. */
export function dotPercent(position: number): string {
  const clamped = Math.min(1, Math.max(0, position));
  return `${Math.round((4 + clamped * 92) * 10) / 10}%`;
}

/**
 * The four fixed statements shown above every result and share, as copy keys under
 * `huvela.assessments.statements`: how you described yourself that day (and, where no
 * classification says otherwise, not a psychological test or a diagnosis); people change; nothing
 * about how well one works, never to decide hiring, promotion, pay or dismissal; who sees it.
 */
export function statementKeys(facts: Pick<ResultFacts, 'notATest' | 'supervised'>): readonly string[] {
  return [
    facts.notATest ? 'that_day_not_a_test' : 'that_day',
    'people_change',
    'not_for_decisions',
    facts.supervised ? 'only_you_and_professional' : 'only_you',
  ];
}
