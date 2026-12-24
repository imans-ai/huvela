/**
 * The pure part of the Collective Agreements screens: what the routes under
 * `/api/huvela/ui/rules/agreements`, `/applicability` and `/individual-agreements` answer (client
 * code never imports server types, ADR 0010), the forms' states and schemas and how they become
 * route input. No Nuxt or Vue runtime import.
 */
import { z } from 'zod';
import { type RuleParameter, type RuleValue, percentToFraction } from './types';

export type PartyRole = 'worker_union' | 'employer_union' | 'employer';
export type TermStatus = 'upcoming' | 'in_force' | 'expired';
export type ApplicabilityOutcome = 'applies' | 'does_not_apply' | 'uncertain' | 'conflict';
export type ProposalOutcome = 'applies' | 'does_not_apply' | 'uncertain';
export type DecisionState = 'proposed' | 'confirmed';
export type DecisionTrigger = 'proposal' | 'context_change' | 'new_agreement';

export const PARTY_ROLES: readonly PartyRole[] = ['worker_union', 'employer_union', 'employer'];
export const OUTCOMES: readonly ApplicabilityOutcome[] = ['applies', 'does_not_apply', 'uncertain', 'conflict'];

export interface AgreementParty {
  readonly role: PartyRole;
  readonly name: string;
  readonly taxId: string | null;
}

export interface AgreementInstrument {
  readonly code: string;
  readonly labelKey: string;
  readonly level: 'enterprise' | 'category';
}

export interface ScopeView {
  readonly id: string;
  readonly legalEntityId: string;
  readonly legalEntityName: string;
  readonly establishmentId: string | null;
  readonly establishmentName: string | null;
  readonly category: string | null;
}

export interface AgreementSummary {
  readonly id: string;
  readonly country: string;
  readonly instrument: string;
  readonly instrumentLabelKey: string;
  readonly title: string;
  readonly registration: string | null;
  readonly validFrom: string;
  readonly validTo: string | null;
  readonly status: TermStatus;
  readonly principalId: string | null;
  readonly predecessorId: string | null;
  readonly parties: readonly AgreementParty[];
  readonly scope: readonly ScopeView[];
  readonly version: number;
}

export interface ClauseVersionView {
  readonly id: string;
  readonly revision: number;
  readonly state: 'draft' | 'approved';
  readonly text: string;
  readonly value: RuleValue | null;
  readonly effectFrom: string | null;
  readonly effectTo: string | null;
  readonly note: string | null;
  readonly createdAt: string;
  readonly approvedAt: string | null;
  readonly retroactive: boolean;
}

export interface ClauseView {
  readonly id: string;
  readonly agreementId: string;
  readonly number: string;
  readonly title: string;
  readonly parameter: RuleParameter | null;
  readonly current: ClauseVersionView | null;
  readonly draft: ClauseVersionView | null;
  readonly versions: readonly ClauseVersionView[];
}

/** `GET /api/huvela/ui/rules/agreements/[id]`, and what every agreement command answers. */
export interface AgreementDetail extends AgreementSummary {
  readonly on: string;
  readonly signedOn: string | null;
  readonly sourceDocumentId: string | null;
  readonly clauses: readonly ClauseView[];
  readonly principal: AgreementSummary | null;
  readonly addenda: readonly AgreementSummary[];
  readonly predecessor: AgreementSummary | null;
  readonly successors: readonly AgreementSummary[];
  readonly parameters: readonly RuleParameter[];
}

export interface LegalEntityChoice {
  readonly id: string;
  readonly name: string;
  readonly country: string;
  readonly instruments: readonly AgreementInstrument[];
  readonly establishments: readonly { readonly id: string; readonly name: string }[];
}

/** `GET /api/huvela/ui/rules/agreements`. */
export interface AgreementsView {
  readonly on: string;
  readonly agreements: readonly AgreementSummary[];
  readonly legalEntities: readonly LegalEntityChoice[];
}

export interface DecisionView {
  readonly id: string;
  readonly subjectId: string;
  readonly agreementId: string;
  readonly target: 'establishment' | 'relationship';
  readonly legalEntityId: string;
  readonly establishmentId: string | null;
  readonly relationshipId: string | null;
  readonly personId: string | null;
  readonly personName: string | null;
  readonly state: DecisionState;
  readonly outcome: ApplicabilityOutcome;
  readonly proposed: ProposalOutcome;
  readonly reasons: readonly string[];
  readonly trigger: DecisionTrigger;
  /** Left out for a reader without the protected class. */
  readonly evidence?: string | null;
  readonly decidedAt: string | null;
  readonly from: string;
  readonly to: string | null;
  readonly restated: boolean;
}

export interface AgreementApplicability {
  readonly agreementId: string;
  readonly title: string;
  readonly instrument: string;
  readonly validFrom: string;
  readonly validTo: string | null;
  readonly status: TermStatus;
  readonly decision: DecisionView | null;
}

export interface EstablishmentApplicability {
  readonly id: string;
  readonly name: string;
  readonly legalEntityId: string;
  readonly legalEntityName: string;
  readonly agreements: readonly AgreementApplicability[];
  readonly relationships: readonly DecisionView[];
}

/** `GET /api/huvela/ui/rules/applicability`. */
export interface ApplicabilityOverview {
  readonly on: string;
  readonly pending: number;
  readonly establishments: readonly EstablishmentApplicability[];
}

/** One item of `GET /api/huvela/ui/rules/individual-agreements`. */
export interface IndividualAgreementView {
  readonly id: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly personName: string | null;
  readonly legalEntityId: string;
  readonly parameter: RuleParameter | null;
  readonly value?: RuleValue | null;
  readonly acceptanceId: string | null;
  readonly note?: string | null;
  readonly from: string;
  readonly to: string | null;
}

/** Badge colour of a term status. */
export function termColor(status: TermStatus): 'success' | 'neutral' | 'warning' {
  if (status === 'in_force') return 'success';
  if (status === 'upcoming') return 'warning';
  return 'neutral';
}

/** Badge colour of a decision. */
export function decisionColor(decision: Pick<DecisionView, 'state' | 'outcome'> | null): 'success' | 'warning' | 'error' | 'neutral' {
  if (decision === null || decision.state === 'proposed') return 'warning';
  if (decision.outcome === 'applies') return 'success';
  if (decision.outcome === 'conflict') return 'error';
  return 'neutral';
}

/** The copy key of a decision's badge: waiting, or the outcome confirmed. */
export function decisionLabelKey(decision: Pick<DecisionView, 'state' | 'outcome'> | null): string {
  if (decision === null) return 'huvela.agreements.applicability.not_proposed';
  if (decision.state === 'proposed') return 'huvela.agreements.applicability.waiting';
  return `huvela.agreements.outcomes.${decision.outcome}`;
}

const orNull = (text: string) => (text.trim() === '' ? null : text.trim());

// ---------------------------------------------------------------------------------------------
// The agreement form: every field a string; empty means "not given"

export interface AgreementState {
  legalEntityId: string;
  establishmentId: string;
  category: string;
  instrument: string;
  title: string;
  registration: string;
  workerUnion: string;
  workerUnionTaxId: string;
  employerParty: string;
  employerTaxId: string;
  validFrom: string;
  validTo: string;
  signedOn: string;
  predecessorId: string;
  principalId: string;
}

/** A select item cannot carry an empty value: these stand for "every Establishment" and "none". */
export const EVERY_ESTABLISHMENT = 'all';
export const NONE = 'none';

const chosen = (value: string, sentinel: string) => (value === sentinel || value.trim() === '' ? null : value);

export function agreementState(): AgreementState {
  return {
    legalEntityId: '',
    establishmentId: EVERY_ESTABLISHMENT,
    category: '',
    instrument: '',
    title: '',
    registration: '',
    workerUnion: '',
    workerUnionTaxId: '',
    employerParty: '',
    employerTaxId: '',
    validFrom: '',
    validTo: '',
    signedOn: '',
    predecessorId: NONE,
    principalId: NONE,
  };
}

/** The other party of an instrument: an employers' union for a category-level one, the employer for an enterprise-level one. */
export function employerRole(instrument: AgreementInstrument | undefined): PartyRole {
  return instrument?.level === 'enterprise' ? 'employer' : 'employer_union';
}

export function agreementInput(state: AgreementState, instrument: AgreementInstrument | undefined) {
  const parties = [{ role: 'worker_union' as PartyRole, name: state.workerUnion.trim(), taxId: orNull(state.workerUnionTaxId) }];
  if (state.employerParty.trim() !== '') parties.push({ role: employerRole(instrument), name: state.employerParty.trim(), taxId: orNull(state.employerTaxId) });
  const principalId = chosen(state.principalId, NONE);
  return {
    instrument: state.instrument,
    title: state.title.trim(),
    registration: orNull(state.registration),
    parties,
    validFrom: state.validFrom,
    validTo: orNull(state.validTo),
    signedOn: orNull(state.signedOn),
    principalId,
    predecessorId: chosen(state.predecessorId, NONE),
    scope: principalId ? [] : [{ legalEntityId: state.legalEntityId, establishmentId: chosen(state.establishmentId, EVERY_ESTABLISHMENT), category: orNull(state.category) }],
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const agreementSchema = z.object({
  legalEntityId: z.string(),
  establishmentId: z.string(),
  category: z.string().max(200),
  instrument: z.string(),
  title: z.string().min(1, 'required').max(300),
  registration: z.string().max(100),
  workerUnion: z.string().min(1, 'required').max(300),
  workerUnionTaxId: z.string().max(40),
  employerParty: z.string().max(300),
  employerTaxId: z.string().max(40),
  validFrom: z.string().regex(DATE, 'required'),
  validTo: z.string(),
  signedOn: z.string(),
  predecessorId: z.string(),
  principalId: z.string(),
}).superRefine((state, ctx) => {
  if (state.principalId === NONE && state.legalEntityId === '') ctx.addIssue({ code: 'custom', path: ['legalEntityId'], message: 'required' });
  if (state.principalId === NONE && state.instrument === '') ctx.addIssue({ code: 'custom', path: ['instrument'], message: 'required' });
});

// ---------------------------------------------------------------------------------------------
// The clause form: a new clause, or a clause's next version

export interface ClauseState {
  number: string;
  title: string;
  parameterKey: string;
  text: string;
  /** As typed: a percentage for a rate, a whole number for an integer; empty: narrative. */
  value: string;
  effectFrom: string;
  effectTo: string;
  note: string;
}

export function clauseState(clause: ClauseView | null): ClauseState {
  const base = clause?.draft ?? clause?.current ?? null;
  return {
    number: clause?.number ?? '',
    title: clause?.title ?? '',
    parameterKey: clause?.parameter?.key ?? NONE,
    text: base?.text ?? '',
    value: '',
    effectFrom: '',
    effectTo: '',
    note: '',
  };
}

/** The value of a clause form in the parameter's wire form, or `null` for a narrative clause. */
export function clauseValue(state: ClauseState, parameter: RuleParameter | undefined): RuleValue | null {
  if (!parameter || state.value.trim() === '') return null;
  if (parameter.type === 'rate') return percentToFraction(state.value) ?? state.value.trim();
  if (parameter.type === 'boolean') return state.value === 'true';
  return Number(state.value);
}

export function clauseVersionInput(state: ClauseState, parameter: RuleParameter | undefined) {
  return {
    text: state.text.trim(),
    value: clauseValue(state, parameter),
    effectFrom: orNull(state.effectFrom),
    effectTo: orNull(state.effectTo),
    note: orNull(state.note),
  };
}

/** The parameter a clause form names, or `null` for a clause on a matter no parameter covers. */
export function clauseParameterKey(state: ClauseState): string | null {
  return chosen(state.parameterKey, NONE);
}

export const clauseSchema = z.object({
  number: z.string().min(1, 'required').max(40),
  title: z.string().min(1, 'required').max(300),
  parameterKey: z.string(),
  text: z.string().min(1, 'required').max(20000),
  value: z.string().max(40),
  effectFrom: z.string(),
  effectTo: z.string(),
  note: z.string().max(500),
});

// ---------------------------------------------------------------------------------------------
// The scope form and the decision form

export interface ScopeState {
  legalEntityId: string;
  establishmentId: string;
  category: string;
}

export const scopeSchema = z.object({
  legalEntityId: z.string().min(1, 'required'),
  establishmentId: z.string(),
  category: z.string().max(200),
});

export function scopeInput(state: ScopeState, agreementId: string) {
  return { agreementId, legalEntityId: state.legalEntityId, establishmentId: chosen(state.establishmentId, EVERY_ESTABLISHMENT), category: orNull(state.category) };
}

export interface DecisionFormState {
  outcome: ApplicabilityOutcome;
  evidence: string;
}

export const decisionSchema = z.object({
  outcome: z.enum(['applies', 'does_not_apply', 'uncertain', 'conflict']),
  evidence: z.string().max(2000),
});

/** Every waiting decision of an overview, for a bulk confirmation of the pack's proposals. */
export function waitingDecisions(establishment: EstablishmentApplicability): DecisionView[] {
  const own = establishment.agreements.map(item => item.decision).filter((decision): decision is DecisionView => decision !== null && decision.state === 'proposed');
  return [...own, ...establishment.relationships.filter(decision => decision.state === 'proposed')];
}

// ---------------------------------------------------------------------------------------------
// Showing a refusal

/** The form field a server issue path names (`scope.0.legalEntityId` → `legalEntityId`, `parties` → `workerUnion`). */
export function formFieldOf(path: string): string {
  if (path === 'parties' || path.startsWith('parties.0')) return 'workerUnion';
  if (path.startsWith('parties.')) return 'employerParty';
  if (path.startsWith('decisions.')) return path.split('.').pop() ?? path;
  if (path.startsWith('scope.')) return path.split('.').pop() ?? 'legalEntityId';
  if (path === 'scope') return 'legalEntityId';
  return path;
}

/** The part of `useImansForm` a refusal needs. */
interface FormErrors {
  clearErrors(): void;
  setServerErrors(map: Record<string, string>): void;
  readonly formError: { value: string | null };
}

/** Puts a refused command's message on the fields it names, or in the strip when it names none of the form's. */
export function showRefusal(form: FormErrors, command: { readonly fields: readonly string[]; readonly message: string | undefined }, formFields: readonly string[]): void {
  const message = command.message ?? '';
  const named = [...new Set(command.fields.map(formFieldOf))].filter(field => formFields.includes(field));
  form.clearErrors();
  if (named.length > 0) form.setServerErrors(Object.fromEntries(named.map(field => [field, message])));
  else form.formError.value = message;
}

/** A key for one opened create form: a repeated submit of the same form creates one record. */
export function newCommandKey(): string {
  return `agreements:${globalThis.crypto.randomUUID()}`;
}
