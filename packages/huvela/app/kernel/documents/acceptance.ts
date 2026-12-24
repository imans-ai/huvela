/**
 * The acceptance, template and policy screens' types (mirroring the routes under
 * `/api/huvela/ui/documents/acceptances`, `/templates` and `/policies`) and their pure helpers:
 * badge colours, the client schemas of the forms, and the input each form sends. No Nuxt or Vue
 * runtime import, so it is tested by Vitest under `test/client/`.
 */
import { z } from 'zod';
import type { ReadLink } from './forms';

export type AcceptanceLevel = 'acknowledgement' | 'simple_signature' | 'qualified_signature';
export type AcceptanceRequestState = 'pending' | 'accepted' | 'superseded' | 'withdrawn' | 'refused' | 'unable';

/** The levels a policy may ask for; the qualified one needs a Signature Provider. */
export const ACCEPTANCE_LEVELS: readonly AcceptanceLevel[] = ['acknowledgement', 'simple_signature', 'qualified_signature'];

export interface AcceptanceSummary {
  readonly id: string;
  readonly acceptedAt: string;
  readonly level: AcceptanceLevel;
  readonly contentHash: string;
  readonly statement: string;
  readonly locale: string;
  readonly evidenceSequence: number;
  readonly authenticationMethod: AuthenticationMethod;
  /** The kiosk it was given at, for `kiosk_pin`. */
  readonly deviceId: string | null;
}

/** How an Acceptance was given: signed in, through a signature provider, recorded on the person's behalf from a signed copy, or with the worker PIN at a kiosk. */
export type AuthenticationMethod = 'host_session' | 'signature_provider' | 'recorded_on_behalf' | 'kiosk_pin';

export interface AcceptanceRequestView {
  readonly id: string;
  readonly documentId: string;
  readonly versionId: string;
  readonly versionNumber: number;
  readonly title: string | null;
  readonly type: string;
  readonly level: AcceptanceLevel;
  readonly state: AcceptanceRequestState;
  readonly agreedValue: string | null;
  readonly policyId: string | null;
  readonly contentHash: string;
  readonly createdAt: string;
  readonly closedAt: string | null;
  readonly acceptance: AcceptanceSummary | null;
  readonly version: number;
}

export interface MyAcceptances {
  readonly linked: boolean;
  readonly pending: readonly AcceptanceRequestView[];
  readonly accepted: readonly AcceptanceRequestView[];
}

export type AcceptanceContent
  = | { readonly kind: 'html'; readonly html: string }
    | { readonly kind: 'file'; readonly link: ReadLink; readonly fileName: string; readonly mediaType: string };

export interface AcceptanceToShow {
  readonly request: AcceptanceRequestView;
  readonly content: AcceptanceContent;
  readonly statement: string;
  readonly locale: string;
  readonly contentHash: string;
  readonly builtIn: boolean;
}

/** What the ceremony dialog shows: every text with its statement, and the hash to send back. */
export interface BundleToShow {
  readonly items: readonly AcceptanceToShow[];
  readonly locale: string;
  readonly hash: string;
}

export interface BundleResult {
  readonly bundleId: string;
  readonly requests: readonly AcceptanceRequestView[];
}

export type SignerState = 'pending' | 'signed' | 'refused' | 'unable' | 'superseded' | 'withdrawn';
export type SignatureMeans = 'in_app' | 'provider' | 'on_behalf' | 'kiosk';

/** One Required Signer of a Document Version and where they stand. */
export interface SignerView {
  readonly id: string;
  readonly position: number;
  readonly role: string;
  readonly personId: string | null;
  readonly relationshipId: string | null;
  readonly externalName: string | null;
  readonly requestId: string | null;
  readonly state: SignerState;
  readonly means: SignatureMeans | null;
  readonly answeredAt: string | null;
}

export interface SignerStates {
  readonly documentId: string;
  readonly versionId: string;
  readonly complete: boolean;
  readonly signers: readonly SignerView[];
}

export interface PolicyView {
  readonly id: string;
  readonly documentId: string;
  readonly legalEntityId: string;
  readonly title: string;
  readonly level: AcceptanceLevel;
  readonly currentVersionId: string | null;
  readonly versionNumber: number;
  readonly publishedAt: string | null;
  /** `list`: members added by hand; `audience`: members stored from an Audience version at each publication. */
  readonly memberSource: PolicyMemberSource;
  readonly audience: AudienceRef | null;
  /** How many people the member list holds. */
  readonly members: number;
  readonly accepted: number;
  readonly version: number;
}

export type PolicyMemberSource = 'list' | 'audience';

/** An Audience version a policy's member list is taken from. */
export interface AudienceRef {
  readonly audienceId: string;
  readonly version: string;
}

export type MemberState = 'accepted' | 'pending' | 'not_asked';

export interface PolicyMemberStatus {
  readonly personId: string;
  readonly relationshipId: string | null;
  readonly legalEntityId: string;
  readonly name: string | null;
  readonly state: MemberState;
  readonly requestId: string | null;
  readonly acceptedAt: string | null;
  readonly acceptedEarlier: boolean;
}

export interface PolicyStatus {
  readonly policy: PolicyView;
  readonly members: readonly PolicyMemberStatus[];
  /** Every published version, newest first, with its member list counted by follow-up state. */
  readonly versions: readonly PolicyVersionFollowUp[];
}

/**
 * Where a member stands on one version: accepted it; was asked and has not accepted, split by how
 * they could (`pending`: they sign in; `kiosk_only`; `no_sign_in`: it must be recorded on their
 * behalf); or `not_applicable` (never asked for that version).
 */
export type FollowUpState = 'accepted' | 'pending' | 'not_applicable' | 'no_sign_in' | 'kiosk_only';

/** The follow-up states in the order the bar draws them. */
export const FOLLOW_UP_STATES: readonly FollowUpState[] = ['accepted', 'pending', 'no_sign_in', 'kiosk_only', 'not_applicable'];

export interface FollowUpPerson {
  readonly personId: string;
  readonly name: string | null;
  readonly state: FollowUpState;
  readonly acceptedAt: string | null;
}

/** One version's follow-up: counts over the whole list, names within the reader's access, and how many are outside it. */
export interface PolicyVersionFollowUp {
  readonly versionId: string;
  readonly number: number;
  readonly issuedAt: string | null;
  readonly current: boolean;
  readonly counts: Readonly<Record<FollowUpState, number>>;
  readonly hidden: Readonly<Record<FollowUpState, number>>;
  readonly people: readonly FollowUpPerson[];
}

export interface PersonMatch {
  readonly personId: string;
  readonly relationshipId: string | null;
  readonly displayName: string;
}

export interface TemplateVersionView {
  readonly id: string;
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly fields: readonly string[];
  readonly bodyHash: string;
  readonly publishedAt: string;
}

export interface TemplateView {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly type: string;
  readonly dataClass: string;
  readonly current: TemplateVersionView | null;
  readonly versionCount: number;
  readonly version: number;
}

export interface TemplateDetail extends TemplateView {
  readonly versions: readonly TemplateVersionView[];
}

export interface MergeFieldView {
  readonly key: string;
  readonly labelKey: string;
  readonly dataClass: string;
  readonly resolved: boolean;
}

type BadgeColor = 'neutral' | 'info' | 'success' | 'warning' | 'error';

export function acceptanceStateColor(state: AcceptanceRequestState): BadgeColor {
  if (state === 'accepted') return 'success';
  if (state === 'pending') return 'warning';
  return 'neutral';
}

export function signerStateColor(state: SignerState): BadgeColor {
  if (state === 'signed') return 'success';
  if (state === 'pending') return 'warning';
  if (state === 'refused' || state === 'unable') return 'error';
  return 'neutral';
}

/**
 * The requests one ceremony can complete: the pending ones of the list, at a level Huvela records
 * itself, at most fifty. A qualified signature is confirmed on its own, through its provider.
 */
export function ceremonyCandidates(requests: readonly AcceptanceRequestView[]): AcceptanceRequestView[] {
  return requests.filter(request => request.state === 'pending' && request.level !== 'qualified_signature').slice(0, 50);
}

export function memberStateColor(state: MemberState): BadgeColor {
  if (state === 'accepted') return 'success';
  if (state === 'pending') return 'warning';
  return 'neutral';
}

/** The share of the member list that accepted the version in force, as a whole percentage. */
export function acceptedShare(policy: Pick<PolicyView, 'members' | 'accepted'>): number {
  return policy.members === 0 ? 0 : Math.round((policy.accepted / policy.members) * 100);
}

/** The locale a statement is asked in, from the UI locale (`pt-BR` → `pt-br`). */
export function statementLocaleOf(uiLocale: string): string {
  const normal = uiLocale.toLowerCase();
  if (normal.startsWith('pt')) return 'pt-br';
  if (normal.startsWith('es')) return 'es';
  return 'en';
}

/** The tone and pattern of each follow-up state on the bar: never colour alone. */
export const FOLLOW_UP_LOOK: Readonly<Record<FollowUpState, { readonly tone: 'chart-1' | 'chart-2' | 'chart-3' | 'chart-7' | 'comparison'; readonly pattern?: 'stripes' | 'dots' | 'cross' }>> = {
  accepted: { tone: 'chart-1' },
  pending: { tone: 'chart-2', pattern: 'stripes' },
  no_sign_in: { tone: 'chart-7', pattern: 'dots' },
  kiosk_only: { tone: 'chart-3', pattern: 'cross' },
  not_applicable: { tone: 'comparison' },
};

/**
 * The key of a follow-up state's label. On a superseded version nothing is pending any more: a
 * member who was asked and did not accept it reads as "not accepted".
 */
export function followUpLabelKey(state: FollowUpState, current: boolean): string {
  return `huvela.acceptance.follow_up.states.${!current && state === 'pending' ? 'not_accepted' : state}`;
}

/** The people of a version a segment lists (everyone when no segment is chosen), and how many of them are outside the reader's access. */
export function followUpRows(version: PolicyVersionFollowUp, state: FollowUpState | null): { people: FollowUpPerson[]; hidden: number } {
  const people = version.people.filter(person => state === null || person.state === state);
  const hidden = state === null
    ? FOLLOW_UP_STATES.reduce((sum, item) => sum + version.hidden[item], 0)
    : version.hidden[state];
  return { people, hidden };
}

/** A follow-up state from a segment key, or `null` when it is none. */
export function followUpStateOf(key: string | null): FollowUpState | null {
  return FOLLOW_UP_STATES.find(state => state === key) ?? null;
}

/** What the reading mode of "Policies and agreements" opens, from the page's `read` query: every pending text at once, one request, or nothing. */
export function readingTarget(query: unknown): { kind: 'all' } | { kind: 'one'; requestId: string } | null {
  const value = Array.isArray(query) ? query[0] : query;
  if (typeof value !== 'string' || value.trim() === '') return null;
  return value === 'all' ? { kind: 'all' } : { kind: 'one', requestId: value };
}

/** One of the viewer's requests by id, pending or accepted. */
export function requestById(mine: MyAcceptances, requestId: string): AcceptanceRequestView | null {
  return mine.pending.find(request => request.id === requestId) ?? mine.accepted.find(request => request.id === requestId) ?? null;
}

/** The viewer's request about a Document to read: the pending one, else the latest accepted. */
export function requestForDocument(mine: MyAcceptances, documentId: string): AcceptanceRequestView | null {
  const pending = mine.pending.find(request => request.documentId === documentId);
  if (pending) return pending;
  const accepted = mine.accepted
    .filter(request => request.documentId === documentId)
    .sort((a, b) => (b.acceptance?.acceptedAt ?? '').localeCompare(a.acceptance?.acceptedAt ?? ''));
  return accepted[0] ?? null;
}

/** The policy form: a new policy (title, level, text, member list) or a new version (text and reason). */
export const policySchema = z.object({
  legalEntityId: z.string(),
  title: z.string().trim().min(1).max(200),
  level: z.enum(['acknowledgement', 'simple_signature', 'qualified_signature']),
  text: z.string().trim().min(1).max(100_000),
  reason: z.string().trim().max(500),
});

export interface PolicyFormState {
  legalEntityId: string;
  title: string;
  level: AcceptanceLevel;
  text: string;
  reason: string;
}

export function policyState(policy: Pick<PolicyView, 'title' | 'level' | 'legalEntityId'> | null): PolicyFormState {
  return { legalEntityId: policy?.legalEntityId ?? '', title: policy?.title ?? '', level: policy?.level ?? 'acknowledgement', text: '', reason: '' };
}

/** The template form: a new template (code, name, class) or a new version (title and body). */
export const templateSchema = z.object({
  code: z.string().trim().regex(/^[a-z][a-z0-9_]{1,59}$/),
  name: z.string().trim().min(1).max(200),
  dataClass: z.string().min(1),
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(100_000),
});

export interface TemplateFormState {
  code: string;
  name: string;
  dataClass: string;
  title: string;
  body: string;
}

export function templateState(template: TemplateView | null): TemplateFormState {
  return {
    code: template?.code ?? '',
    name: template?.name ?? '',
    dataClass: template?.dataClass ?? 'employment',
    title: template?.current?.title ?? '',
    body: template?.current?.body ?? '',
  };
}

/** The placeholder a template body writes for a Merge Field. */
export const fieldPlaceholder = (key: string) => `{{ ${key} }}`;
