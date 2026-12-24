/**
 * Collective Agreements (ADR 0005, item 7): an instrument with its parties, term, scope and
 * clauses, and the versions of each clause. An HR administrator records what was signed; the
 * Country Pack serving the agreement's country checks the instrument and the term and, when a
 * version is approved, the typed value against the law. An approved Clause Version never changes
 * (the database refuses it): a change is a new version, and one that retroacts restates the
 * Applicability Decisions it touches so Period Locks record Period Impacts instead of a closed
 * period being recalculated.
 *
 * The agreement is never a Company Policy and never applies by itself: it feeds the resolver only
 * through a person's confirmed Applicability Decision (`./applicability.ts`).
 */
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../audit';
import { portFor } from '../country';
import { getDocument } from '../documents';
import { HuvelaError } from '../errors';
import { type CommandContext, type Context, type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, defineSubjectKind } from '../ids';
import { type EstablishmentView, type LegalEntityView, getEstablishment, getLegalEntity, listEstablishments, listLegalEntities } from '../structure';
import { Instant, LocalDate, TimeZone, today } from '../time';
import {
  type AgreementFacts, type ClauseFacts, type ClauseVersionState, PARTY_ROLES, type PartyRole, type Term, type TermStatus, effectOf, termStatus,
  termWithin,
} from './domain/agreements';
import type { OfferedCandidate, RuleParameter } from './domain/decide';
import { type QualifierValues, type RuleEntry, decodeRuleEntry, encodeRuleEntry, isQualifiedRows, parseRuleEntry } from './domain/qualifiers';
import { type RuleValue, ruleValueKey } from './domain/values';
import { type AgreementInstrument, type AgreementRules, agreementsPort } from './ports';
import { ruleParameter, ruleParameters } from './registry';
import { checkAgainstLaw } from './resolver';
import { type AgreementParty, agreementClause, agreementClauseVersion, agreementScope, collectiveAgreement } from './schema';
import { reportResolutionWrite } from './stream';

export const collectiveAgreementKind = defineSubjectKind('collective_agreement');
export const agreementClauseKind = defineSubjectKind('agreement_clause');

type AgreementRow = typeof collectiveAgreement.$inferSelect;
type ScopeRow = typeof agreementScope.$inferSelect;
type ClauseRow = typeof agreementClause.$inferSelect;
type VersionRow = typeof agreementClauseVersion.$inferSelect;

// ---------------------------------------------------------------------------------------------
// Errors and small helpers

/** A typed refusal that names the input field, so a form marks it. */
export function refuseAgreement(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: string | null, params: Record<string, string> = {}, i18nKey?: string): HuvelaError {
  const key = i18nKey ?? `huvela.agreements.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey: key,
    params,
    message: `rules.agreements: ${rule}`,
    details: field ? { issues: [{ path: [field], code: rule, message: key }] } : { rule },
  });
}

export const agreementNotFound = () => new HuvelaError('not_found', { params: { subject: 'collective_agreement' }, message: 'rules: no collective agreement' });

const text = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim() ?? '';
  return trimmed.length === 0 ? null : trimmed;
};

function required(value: string | null | undefined, field: string): string {
  const found = text(value);
  if (found === null) throw refuseAgreement('invalid_input', 'required', field);
  return found;
}

/** Who did it, as the audit and the decision rows name them. */
export function actorOf(ctx: Context): string {
  return ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId;
}

const subjectOf = (row: AgreementRow) => ({ kind: collectiveAgreementKind, id: row.id });

// ---------------------------------------------------------------------------------------------
// Reading rows

export async function findAgreement(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<AgreementRow> {
  const query = ctx.tx.select().from(collectiveAgreement)
    .where(and(eq(collectiveAgreement.organizationId, ctx.organization.id), eq(collectiveAgreement.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw agreementNotFound();
  return row;
}

export async function scopeOf(ctx: OperationContext, agreementIds: readonly Id[]): Promise<ScopeRow[]> {
  if (agreementIds.length === 0) return [];
  return ctx.tx.select().from(agreementScope)
    .where(and(eq(agreementScope.organizationId, ctx.organization.id), inArray(agreementScope.agreementId, [...agreementIds])))
    .orderBy(asc(agreementScope.createdAt), asc(agreementScope.id));
}

async function clausesOf(ctx: OperationContext, agreementIds: readonly Id[]): Promise<{ clauses: ClauseRow[]; versions: VersionRow[] }> {
  if (agreementIds.length === 0) return { clauses: [], versions: [] };
  const clauses = await ctx.tx.select().from(agreementClause)
    .where(and(eq(agreementClause.organizationId, ctx.organization.id), inArray(agreementClause.agreementId, [...agreementIds])))
    .orderBy(asc(agreementClause.createdAt), asc(agreementClause.id));
  if (clauses.length === 0) return { clauses, versions: [] };
  const versions = await ctx.tx.select().from(agreementClauseVersion)
    .where(and(eq(agreementClauseVersion.organizationId, ctx.organization.id), inArray(agreementClauseVersion.clauseId, clauses.map(clause => clause.id))))
    .orderBy(asc(agreementClauseVersion.revision));
  return { clauses, versions };
}

export const termOf = (row: Pick<AgreementRow, 'validFrom' | 'validTo'>): Term => ({ from: row.validFrom, to: row.validTo });

/** The pack's agreement rules for a country on a date. */
function rulesFor(country: string, on: LocalDate): AgreementRules {
  return portFor({ country }, agreementsPort, on);
}

/** The agreements' facts the resolver's source reads: each principal with its addenda's clauses. */
export async function agreementFacts(ctx: OperationContext, rows: readonly AgreementRow[]): Promise<AgreementFacts[]> {
  const { clauses, versions } = await clausesOf(ctx, rows.map(row => row.id));
  return rows.map(row => ({
    id: row.id,
    title: row.title,
    instrument: row.instrument,
    term: termOf(row),
    clauses: clauses.filter(clause => clause.agreementId === row.id).map((clause): ClauseFacts => ({
      id: clause.id,
      number: clause.number,
      title: clause.title,
      parameterKey: clause.parameterKey,
      versions: versions.filter(version => version.clauseId === clause.id).map(version => ({
        id: version.id,
        revision: version.revision,
        state: version.state,
        value: version.value,
        effectFrom: version.effectFrom,
        effectTo: version.effectTo,
        approvedAt: version.approvedAt,
      })),
    })),
  }));
}

/** The principals whose scope names the Legal Entity, with their addenda, in force on the date. */
export async function agreementsInForce(ctx: OperationContext, input: { legalEntityId: Id; on: LocalDate }): Promise<{ principal: AgreementRow; addenda: AgreementRow[]; scope: ScopeRow[] }[]> {
  const lines = await ctx.tx.select().from(agreementScope)
    .where(and(eq(agreementScope.organizationId, ctx.organization.id), eq(agreementScope.legalEntityId, input.legalEntityId)));
  const ids = [...new Set(lines.map(line => line.agreementId))];
  if (ids.length === 0) return [];
  const principals = (await ctx.tx.select().from(collectiveAgreement)
    .where(and(eq(collectiveAgreement.organizationId, ctx.organization.id), inArray(collectiveAgreement.id, ids), isNull(collectiveAgreement.principalId))))
    .filter(row => termStatus(termOf(row), input.on) === 'in_force');
  if (principals.length === 0) return [];
  const addenda = await ctx.tx.select().from(collectiveAgreement)
    .where(and(eq(collectiveAgreement.organizationId, ctx.organization.id), inArray(collectiveAgreement.principalId, principals.map(row => row.id))));
  const scope = await scopeOf(ctx, principals.map(row => row.id));
  return principals.map(principal => ({
    principal,
    addenda: addenda.filter(row => row.principalId === principal.id),
    scope: scope.filter(line => line.agreementId === principal.id),
  }));
}

// ---------------------------------------------------------------------------------------------
// Inputs and views

export interface PartyInput {
  readonly role: PartyRole;
  readonly name: string;
  readonly taxId?: string | null;
}

export interface ScopeInput {
  readonly legalEntityId: Id;
  /** `null` or left out: every Establishment of the Legal Entity. */
  readonly establishmentId?: Id | null;
  readonly category?: string | null;
}

export interface RegisterAgreementInput {
  /** The pack's instrument code; an addendum takes its principal's. */
  readonly instrument: string;
  readonly title: string;
  readonly registration?: string | null;
  readonly parties: readonly PartyInput[];
  /** Inclusive term. */
  readonly validFrom: LocalDate;
  readonly validTo?: LocalDate | null;
  readonly signedOn?: LocalDate | null;
  /** The signed instrument, a Document the actor may read. */
  readonly sourceDocumentId?: Id | null;
  /** For an addendum: the agreement it alters or completes. Its scope is the principal's. */
  readonly principalId?: Id | null;
  /** For a renewal: the agreement it follows. */
  readonly predecessorId?: Id | null;
  /** The first scope lines; at least one, unless this is an addendum. */
  readonly scope?: readonly ScopeInput[];
}

export interface ScopeView {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly legalEntityName: string;
  readonly establishmentId: Id | null;
  /** `null` for a line on every Establishment. */
  readonly establishmentName: string | null;
  readonly category: string | null;
}

export interface ClauseVersionView {
  readonly id: Id;
  readonly revision: number;
  readonly state: ClauseVersionState;
  readonly text: string;
  /** One value, or the rows of a qualified parameter; `null` for a narrative clause. */
  readonly value: RuleEntry | null;
  /** The effect as stored (`null`: the agreement's start or end). */
  readonly effectFrom: LocalDate | null;
  readonly effectTo: LocalDate | null;
  readonly note: string | null;
  readonly createdAt: Instant;
  readonly approvedAt: Instant | null;
  /** Approved with an effect that starts before the day it was approved. */
  readonly retroactive: boolean;
}

export interface ClauseView {
  readonly id: Id;
  readonly agreementId: Id;
  readonly number: string;
  readonly title: string;
  readonly parameter: RuleParameter | null;
  /** The approved version in effect on the agreement's `on`, else `null`. */
  readonly current: ClauseVersionView | null;
  /** The draft waiting for approval, if any. */
  readonly draft: ClauseVersionView | null;
  /** Every version, newest first. */
  readonly versions: readonly ClauseVersionView[];
}

export interface AgreementSummary {
  readonly id: Id;
  readonly country: string;
  readonly instrument: string;
  readonly instrumentLabelKey: string;
  readonly title: string;
  readonly registration: string | null;
  readonly validFrom: LocalDate;
  readonly validTo: LocalDate | null;
  readonly status: TermStatus;
  readonly principalId: Id | null;
  readonly predecessorId: Id | null;
  readonly parties: readonly AgreementParty[];
  /** Names of the Legal Entities and Establishments it may apply to. */
  readonly scope: readonly ScopeView[];
  readonly version: number;
}

export interface AgreementDetail extends AgreementSummary {
  readonly on: LocalDate;
  readonly signedOn: LocalDate | null;
  readonly sourceDocumentId: Id | null;
  /** The principal's clauses, then each addendum's, by number. */
  readonly clauses: readonly ClauseView[];
  readonly principal: AgreementSummary | null;
  readonly addenda: readonly AgreementSummary[];
  readonly predecessor: AgreementSummary | null;
  readonly successors: readonly AgreementSummary[];
  /** The Rule Parameters a clause may set. */
  readonly parameters: readonly RuleParameter[];
}

export interface LegalEntityChoice {
  readonly id: Id;
  readonly name: string;
  readonly country: string;
  readonly instruments: readonly AgreementInstrument[];
  readonly establishments: readonly { readonly id: Id; readonly name: string }[];
}

export interface AgreementsView {
  readonly on: LocalDate;
  readonly agreements: readonly AgreementSummary[];
  /** The Legal Entities an agreement may be registered for, with their pack's instruments and Establishments. */
  readonly legalEntities: readonly LegalEntityChoice[];
}

interface Names {
  readonly entities: ReadonlyMap<Id, LegalEntityView>;
  readonly establishments: ReadonlyMap<Id, EstablishmentView>;
}

async function names(ctx: OperationContext): Promise<Names> {
  const entities = new Map((await listLegalEntities(ctx, { includeInactive: true })).map(entity => [entity.id, entity]));
  const establishments = new Map((await listEstablishments(ctx, { includeInactive: true })).map(item => [item.id, item]));
  return { entities, establishments };
}

const establishmentName = (item: EstablishmentView | undefined) => item?.attributes?.name ?? item?.registrationFormatted ?? null;

function instrumentLabel(country: string, instrument: string, on: LocalDate): string {
  try {
    return rulesFor(country, on).instruments.find(item => item.code === instrument)?.labelKey ?? 'huvela.agreements.instruments.unknown';
  }
  catch {
    return 'huvela.agreements.instruments.unknown';
  }
}

function summaryOf(row: AgreementRow, scope: readonly ScopeRow[], known: Names, on: LocalDate): AgreementSummary {
  return {
    id: row.id,
    country: row.country,
    instrument: row.instrument,
    instrumentLabelKey: instrumentLabel(row.country, row.instrument, row.validFrom),
    title: row.title,
    registration: row.registration,
    validFrom: row.validFrom,
    validTo: row.validTo,
    status: termStatus(termOf(row), on),
    principalId: row.principalId,
    predecessorId: row.predecessorId,
    parties: row.parties,
    scope: scope.filter(line => line.agreementId === row.id).map(line => ({
      id: line.id,
      legalEntityId: line.legalEntityId,
      legalEntityName: known.entities.get(line.legalEntityId)?.displayName ?? '',
      establishmentId: line.establishmentId,
      establishmentName: line.establishmentId ? establishmentName(known.establishments.get(line.establishmentId)) : null,
      category: line.category,
    })),
    version: row.version,
  };
}

/** The zone an agreement's days are read in: the first Legal Entity of its scope's, else UTC. */
function zoneOf(scope: readonly ScopeRow[], entities: ReadonlyMap<Id, LegalEntityView>): TimeZone {
  return scope.map(line => entities.get(line.legalEntityId)?.timeZone).find(value => value !== undefined) ?? TimeZone.utc;
}

/** "Today" for an agreement, in its zone. */
export function todayForAgreement(ctx: Context, scope: readonly ScopeRow[], entities: ReadonlyMap<Id, LegalEntityView>): LocalDate {
  return today(ctx.clock, zoneOf(scope, entities));
}

function versionView(row: VersionRow, parameter: RuleParameter | null, dayOf: (instant: Instant) => LocalDate, term: Term): ClauseVersionView {
  const effect = effectOf(row, term);
  return {
    id: row.id,
    revision: row.revision,
    state: row.state,
    text: row.text,
    value: row.value === null || parameter === null ? null : decodeRuleEntry(parameter, row.value),
    effectFrom: row.effectFrom,
    effectTo: row.effectTo,
    note: row.note,
    createdAt: row.createdAt,
    approvedAt: row.approvedAt,
    retroactive: row.approvedAt !== null && effect.from < dayOf(row.approvedAt),
  };
}

const parameterOrNull = (key: string | null): RuleParameter | null => {
  if (key === null) return null;
  try {
    return ruleParameter(key);
  }
  catch {
    return null;
  }
};

// ---------------------------------------------------------------------------------------------
// Commands

function checkParties(parties: readonly PartyInput[]): AgreementParty[] {
  const checked = parties.map((party, index) => {
    if (!PARTY_ROLES.includes(party.role)) throw refuseAgreement('invalid_input', 'party_role', `parties.${index}.role`);
    return { role: party.role, name: required(party.name, `parties.${index}.name`), taxId: text(party.taxId) };
  });
  if (!checked.some(party => party.role === 'worker_union')) throw refuseAgreement('invalid_input', 'worker_union_required', 'parties');
  return checked;
}

function checkTerm(country: string, instrument: string, validFrom: LocalDate, validTo: LocalDate | null): void {
  if (validTo !== null && validTo < validFrom) throw refuseAgreement('invalid_input', 'term_order', 'validTo');
  const rules = rulesFor(country, validFrom);
  for (const issue of rules.checkTerm({ instrument, validFrom, validTo })) {
    throw refuseAgreement('invalid_input', issue.ruleKey.split('.').pop() ?? 'term', issue.field, { ...issue.params }, issue.ruleKey);
  }
}

/** A scope line checked against the agreement's country: the Legal Entity, and the Establishment belongs to it. */
async function checkScopeLine(ctx: OperationContext, country: string, line: ScopeInput, field: string): Promise<{ legalEntityId: Id; establishmentId: Id | null; category: string | null }> {
  const entity = await getLegalEntity(ctx, { id: line.legalEntityId });
  if (entity.country !== country) throw refuseAgreement('domain_rule_violated', 'scope_country', `${field}.legalEntityId`, { country });
  const establishmentId = line.establishmentId ?? null;
  if (establishmentId !== null) {
    const found = await getEstablishment(ctx, { id: establishmentId });
    if (found.legalEntityId !== entity.id) throw refuseAgreement('domain_rule_violated', 'establishment_of_another_entity', `${field}.establishmentId`);
  }
  return { legalEntityId: entity.id, establishmentId, category: text(line.category) };
}

/**
 * Registers a Collective Agreement: its instrument, parties, term and first scope lines, or an
 * addendum to a principal (which shares the principal's instrument and scope and lives inside its
 * term), or a renewal of a predecessor. The pack serving the country refuses an unknown instrument
 * or a term outside the law (in Brazil, two years at most).
 */
export const registerAgreement = defineCommand('rules.registerAgreement', async (ctx, input: RegisterAgreementInput): Promise<AgreementDetail> => {
  const title = required(input.title, 'title');
  const parties = checkParties(input.parties);
  const validTo = input.validTo ?? null;
  const principal = input.principalId ? await findAgreement(ctx, input.principalId) : null;
  if (principal && principal.principalId !== null) throw refuseAgreement('domain_rule_violated', 'addendum_of_addendum', 'principalId');
  const predecessor = input.predecessorId ? await findAgreement(ctx, input.predecessorId) : null;
  if (predecessor && predecessor.principalId !== null) throw refuseAgreement('domain_rule_violated', 'renewal_of_addendum', 'predecessorId');

  let country: string;
  const lines: { legalEntityId: Id; establishmentId: Id | null; category: string | null }[] = [];
  if (principal) {
    country = principal.country;
    if (!termWithin({ from: input.validFrom, to: validTo }, termOf(principal))) throw refuseAgreement('domain_rule_violated', 'addendum_outside_principal', 'validTo');
  }
  else {
    const scope = input.scope ?? [];
    const first = scope[0];
    if (!first) throw refuseAgreement('invalid_input', 'scope_required', 'scope');
    country = (await getLegalEntity(ctx, { id: first.legalEntityId })).country;
    for (const [index, line] of scope.entries()) lines.push(await checkScopeLine(ctx, country, line, `scope.${index}`));
  }
  if (predecessor && predecessor.country !== country) throw refuseAgreement('domain_rule_violated', 'scope_country', 'predecessorId', { country });
  const instrument = principal ? principal.instrument : required(input.instrument, 'instrument');
  checkTerm(country, instrument, input.validFrom, validTo);
  const sourceDocumentId = input.sourceDocumentId ?? null;
  if (sourceDocumentId) await getDocument(ctx, { id: sourceDocumentId });

  const [row] = await ctx.tx.insert(collectiveAgreement).values({
    organizationId: ctx.organization.id,
    country,
    instrument,
    title,
    registration: text(input.registration),
    parties,
    validFrom: input.validFrom,
    validTo,
    signedOn: input.signedOn ?? null,
    sourceDocumentId,
    principalId: principal?.id ?? null,
    predecessorId: predecessor?.id ?? null,
  }).returning();
  const created = row!;
  if (lines.length > 0) await ctx.tx.insert(agreementScope).values(lines.map(line => ({ organizationId: ctx.organization.id, agreementId: created.id, ...line })));
  await recordAuditEvent(ctx, {
    action: 'rules.collective_agreement.registered',
    subject: subjectOf(created),
    changes: [{
      table: collectiveAgreement,
      id: created.id,
      fields: [
        { column: collectiveAgreement.title, to: title },
        { column: collectiveAgreement.instrument, to: instrument },
        { column: collectiveAgreement.validFrom, to: input.validFrom },
        { column: collectiveAgreement.validTo, to: validTo },
      ],
    }],
  });
  return agreementDetail(ctx, created.id, null);
});

async function bump(ctx: OperationContext, row: AgreementRow): Promise<void> {
  await ctx.tx.update(collectiveAgreement).set({ version: sql`${collectiveAgreement.version} + 1` }).where(eq(collectiveAgreement.id, row.id));
}

/** Adds a scope line (a Legal Entity, or one of its Establishments, with an optional declared category). Send the agreement's version. */
export const addAgreementScope = defineCommand('rules.addAgreementScope', async (ctx, input: ScopeInput & { agreementId: Id }): Promise<AgreementDetail> => {
  const row = await findAgreement(ctx, input.agreementId, { lock: true });
  ctx.expectVersion(row.version);
  if (row.principalId !== null) throw refuseAgreement('domain_rule_violated', 'addendum_scope', null);
  const line = await checkScopeLine(ctx, row.country, input, 'scope');
  const existing = await scopeOf(ctx, [row.id]);
  if (existing.some(item => item.legalEntityId === line.legalEntityId && item.establishmentId === line.establishmentId)) {
    throw refuseAgreement('domain_rule_violated', 'scope_duplicate', 'establishmentId');
  }
  const [inserted] = await ctx.tx.insert(agreementScope).values({ organizationId: ctx.organization.id, agreementId: row.id, ...line }).returning();
  await bump(ctx, row);
  await recordAuditEvent(ctx, {
    action: 'rules.collective_agreement.scope_added',
    subject: { ...subjectOf(row), legalEntityId: line.legalEntityId },
    changes: [{ table: agreementScope, id: inserted!.id, fields: [agreementScope.legalEntityId, agreementScope.establishmentId, agreementScope.category] }],
  });
  return agreementDetail(ctx, row.id, null);
});

export interface ClauseVersionInput {
  /** The clause's literal text, as signed. */
  readonly text: string;
  /**
   * The typed value in the parameter's wire form (rows for a qualified parameter); `null` or left
   * out: a narrative clause, which forces review.
   */
  readonly value?: RuleEntry | null;
  /** Inclusive economic effect inside the term; left out: the agreement's start or end. */
  readonly effectFrom?: LocalDate | null;
  readonly effectTo?: LocalDate | null;
  readonly note?: string | null;
}

function checkVersion(agreement: AgreementRow, parameter: RuleParameter | null, input: ClauseVersionInput) {
  const value = input.value === undefined || input.value === null ? null : parameter ? parseRuleEntry(parameter, input.value) : null;
  if (parameter === null && input.value !== undefined && input.value !== null) throw refuseAgreement('invalid_input', 'value_without_parameter', 'value');
  const effect = { from: input.effectFrom ?? null, to: input.effectTo ?? null };
  if (effect.from !== null && effect.to !== null && effect.to < effect.from) throw refuseAgreement('invalid_input', 'effect_order', 'effectTo');
  if (!termWithin(effectOf({ effectFrom: effect.from, effectTo: effect.to }, termOf(agreement)), termOf(agreement))) {
    throw refuseAgreement('domain_rule_violated', 'effect_outside_term', effect.from !== null && effect.from < agreement.validFrom ? 'effectFrom' : 'effectTo');
  }
  return {
    text: required(input.text, 'text'),
    value: value === null ? null : encodeRuleEntry(value),
    effectFrom: effect.from,
    effectTo: effect.to,
    note: text(input.note),
  };
}

/** Adds a clause, on a Rule Parameter or on none, with its first version as a draft. Send the agreement's version. */
export const addClause = defineCommand('rules.addClause', async (ctx, input: ClauseVersionInput & { agreementId: Id; number: string; title: string; parameterKey?: string | null }): Promise<AgreementDetail> => {
  const agreement = await findAgreement(ctx, input.agreementId, { lock: true });
  ctx.expectVersion(agreement.version);
  const parameter = input.parameterKey ? ruleParameter(input.parameterKey) : null;
  const version = checkVersion(agreement, parameter, input);
  const [clause] = await ctx.tx.insert(agreementClause).values({
    organizationId: ctx.organization.id,
    agreementId: agreement.id,
    number: required(input.number, 'number'),
    title: required(input.title, 'title'),
    parameterKey: parameter?.key ?? null,
  }).returning();
  await ctx.tx.insert(agreementClauseVersion).values({
    organizationId: ctx.organization.id,
    clauseId: clause!.id,
    revision: 1,
    state: 'draft',
    createdBy: actorOf(ctx),
    ...version,
  });
  await bump(ctx, agreement);
  await recordAuditEvent(ctx, {
    action: 'rules.agreement_clause.added',
    subject: { kind: agreementClauseKind, id: clause!.id },
    changes: [{ table: agreementClause, id: clause!.id, fields: [agreementClause.number, agreementClause.title, agreementClause.parameterKey] }],
  });
  return agreementDetail(ctx, agreement.id, null);
});

async function clauseWithAgreement(ctx: OperationContext, clauseId: Id): Promise<{ clause: ClauseRow; agreement: AgreementRow }> {
  const [clause] = await ctx.tx.select().from(agreementClause)
    .where(and(eq(agreementClause.organizationId, ctx.organization.id), eq(agreementClause.id, clauseId)));
  if (!clause) throw new HuvelaError('not_found', { params: { subject: 'agreement_clause' }, message: 'rules: no agreement clause' });
  return { clause, agreement: await findAgreement(ctx, clause.agreementId, { lock: true }) };
}

/**
 * Writes the clause's next version as a draft, or replaces the draft waiting for approval. An
 * approved version is never edited. Send the agreement's version.
 */
export const draftClauseVersion = defineCommand('rules.draftClauseVersion', async (ctx, input: ClauseVersionInput & { clauseId: Id }): Promise<AgreementDetail> => {
  const { clause, agreement } = await clauseWithAgreement(ctx, input.clauseId);
  ctx.expectVersion(agreement.version);
  const version = checkVersion(agreement, parameterOrNull(clause.parameterKey), input);
  const existing = await ctx.tx.select().from(agreementClauseVersion)
    .where(and(eq(agreementClauseVersion.organizationId, ctx.organization.id), eq(agreementClauseVersion.clauseId, clause.id)));
  const draft = existing.find(row => row.state === 'draft');
  let id: Id;
  if (draft) {
    await ctx.tx.update(agreementClauseVersion).set(version).where(eq(agreementClauseVersion.id, draft.id));
    id = draft.id;
  }
  else {
    const revision = existing.reduce((max, row) => Math.max(max, row.revision), 0) + 1;
    const [inserted] = await ctx.tx.insert(agreementClauseVersion).values({
      organizationId: ctx.organization.id,
      clauseId: clause.id,
      revision,
      state: 'draft',
      createdBy: actorOf(ctx),
      ...version,
    }).returning();
    id = inserted!.id;
  }
  await bump(ctx, agreement);
  await recordAuditEvent(ctx, {
    action: 'rules.agreement_clause_version.drafted',
    subject: { kind: agreementClauseKind, id: clause.id },
    changes: [{ table: agreementClauseVersion, id, fields: [agreementClauseVersion.text, agreementClauseVersion.value, agreementClauseVersion.effectFrom, agreementClauseVersion.effectTo] }],
  });
  return agreementDetail(ctx, agreement.id, null);
});

/**
 * The pack's verdict on a clause's typed value (each row of a qualified one, with its qualifiers):
 * a value outside a legal limit, or an amount the law's limit cannot be compared with, is never
 * approved (record it as narrative instead).
 */
async function checkClauseValue(ctx: OperationContext, agreement: AgreementRow, parameter: RuleParameter, entry: RuleEntry, effectFrom: LocalDate): Promise<void> {
  const scope = await scopeOf(ctx, [agreement.principalId ?? agreement.id]);
  const first = scope[0];
  if (!first) return;
  const entity = await getLegalEntity(ctx, { id: first.legalEntityId });
  const values: { value: RuleValue; qualifiers: QualifierValues; field: string }[] = isQualifiedRows(entry)
    ? entry.rows.map((row, index) => ({ value: row.value, qualifiers: row.qualifiers, field: `value.rows.${index}.value` }))
    : [{ value: entry, qualifiers: {}, field: 'value' }];
  for (const item of values) checkOneClauseValue(agreement, parameter, entity, item, effectFrom);
}

function checkOneClauseValue(agreement: AgreementRow, parameter: RuleParameter, entity: LegalEntityView, item: { value: RuleValue; qualifiers: QualifierValues; field: string }, effectFrom: LocalDate): void {
  const { value } = item;
  const proposed: OfferedCandidate = {
    id: 'collective_agreement:proposed',
    source: 'collective_agreement',
    value,
    validFrom: effectFrom,
    validTo: null,
    origin: { labelKey: 'huvela.agreements.sources.collective_agreement', label: agreement.title, reference: null, pin: null, recordId: null, versionId: null, recordedAt: null },
    facts: { instrument: agreement.instrument },
  };
  const decision = checkAgainstLaw({ parameter, legalEntity: entity, date: effectFrom, candidate: proposed, qualifiers: item.qualifiers });
  const failed = decision.floorChecks.find(check => check.candidateId === proposed.id && !check.passed);
  if (failed) {
    const rule = failed.mismatch ? 'unit_mismatch' : failed.bound === 'minimum' ? 'below_floor' : 'above_maximum';
    throw refuseAgreement('domain_rule_violated', rule, item.field, {
      limit: ruleValueKey(failed.limit),
      reference: failed.reference,
    });
  }
}

/** What the applicability part does when a version that retroacts is approved. */
export type RetroactiveApproval = (ctx: CommandContext, input: { agreementId: Id; versionId: Id; effect: Term; approvedOn: LocalDate; reason: string }) => Promise<void>;

let onRetroactive: RetroactiveApproval | null = null;

/** Installed once by `./applicability.ts`, which owns the decision Timeline. */
export function handleRetroactiveApprovals(handler: RetroactiveApproval): void {
  onRetroactive = handler;
}

/**
 * Approves a clause's draft: from now on it is immutable and, if the agreement applies, feeds the
 * resolver. A typed value outside the law's limits is refused. A version whose economic effect
 * starts before today restates the confirmed decisions it reaches, so the Period Locks that pinned
 * them record Period Impacts. Send the agreement's version.
 */
export const approveClauseVersion = defineCommand('rules.approveClauseVersion', async (ctx, input: { versionId: Id }): Promise<AgreementDetail> => {
  const [version] = await ctx.tx.select().from(agreementClauseVersion)
    .where(and(eq(agreementClauseVersion.organizationId, ctx.organization.id), eq(agreementClauseVersion.id, input.versionId)));
  if (!version) throw new HuvelaError('not_found', { params: { subject: 'agreement_clause_version' }, message: 'rules: no clause version' });
  const { clause, agreement } = await clauseWithAgreement(ctx, version.clauseId);
  ctx.expectVersion(agreement.version);
  if (version.state !== 'draft') throw refuseAgreement('domain_rule_violated', 'already_approved', null);
  const parameter = parameterOrNull(clause.parameterKey);
  const effect = effectOf(version, termOf(agreement));
  if (parameter && version.value !== null) await checkClauseValue(ctx, agreement, parameter, decodeRuleEntry(parameter, version.value), effect.from);
  const approvedAt = ctx.clock.now();
  await ctx.tx.update(agreementClauseVersion).set({ state: 'approved', approvedAt, approvedBy: actorOf(ctx) }).where(eq(agreementClauseVersion.id, version.id));
  await bump(ctx, agreement);
  await recordAuditEvent(ctx, {
    action: 'rules.agreement_clause_version.approved',
    subject: { kind: agreementClauseKind, id: clause.id },
    changes: [{ table: agreementClauseVersion, id: version.id, fields: [{ column: agreementClauseVersion.state, from: 'draft', to: 'approved' }] }],
  });
  const known = await names(ctx);
  const scope = await scopeOf(ctx, [agreement.principalId ?? agreement.id]);
  if (parameter) {
    for (const legalEntityId of new Set(scope.map(line => line.legalEntityId))) {
      await reportResolutionWrite(ctx, {
        subjectId: legalEntityId,
        from: effect.from,
        to: effect.to === null ? null : LocalDate.addDays(effect.to, 1),
        kind: 'clause_version',
        id: version.id,
      });
    }
  }
  const approvedOn = todayForAgreement(ctx, scope, known.entities);
  if (onRetroactive && effect.from < approvedOn) {
    await onRetroactive(ctx, {
      agreementId: agreement.principalId ?? agreement.id,
      versionId: version.id,
      effect,
      approvedOn,
      reason: `${clause.number} (${version.revision}) approved with effect from ${effect.from}`,
    });
  }
  return agreementDetail(ctx, agreement.id, null);
});

// ---------------------------------------------------------------------------------------------
// Queries

async function agreementDetail(ctx: OperationContext, id: Id, on: LocalDate | null): Promise<AgreementDetail> {
  const row = await findAgreement(ctx, id);
  const related = await ctx.tx.select().from(collectiveAgreement).where(and(
    eq(collectiveAgreement.organizationId, ctx.organization.id),
    sql`(${collectiveAgreement.principalId} = ${row.id} or ${collectiveAgreement.predecessorId} = ${row.id} or ${collectiveAgreement.id} = ${row.principalId ?? row.id} or ${collectiveAgreement.id} = ${row.predecessorId ?? row.id})`,
  )).orderBy(asc(collectiveAgreement.validFrom), asc(collectiveAgreement.id));
  const all = [row, ...related.filter(item => item.id !== row.id)];
  const scope = await scopeOf(ctx, all.map(item => item.principalId ?? item.id));
  const known = await names(ctx);
  const principalId = row.principalId ?? row.id;
  const date = on ?? todayForAgreement(ctx, scope.filter(line => line.agreementId === principalId), known.entities);
  const summary = (item: AgreementRow) => summaryOf(item, scope.map(line => (line.agreementId === (item.principalId ?? item.id) ? { ...line, agreementId: item.id } : line)), known, date);
  const addenda = row.principalId === null ? related.filter(item => item.principalId === row.id) : [];
  const shown = [row, ...addenda];
  const { clauses, versions } = await clausesOf(ctx, shown.map(item => item.id));
  const zone = zoneOf(scope.filter(line => line.agreementId === principalId), known.entities);
  const dayOf = (instant: Instant) => Instant.inZone(instant, zone).date;
  return {
    ...summary(row),
    on: date,
    signedOn: row.signedOn,
    sourceDocumentId: row.sourceDocumentId,
    clauses: clauses.map((clause) => {
      const owner = shown.find(item => item.id === clause.agreementId)!;
      const parameter = parameterOrNull(clause.parameterKey);
      const views = versions.filter(version => version.clauseId === clause.id).map(version => versionView(version, parameter, dayOf, termOf(owner)));
      const approved = views.filter(version => version.state === 'approved' && termStatus(effectOf(version, termOf(owner)), date) === 'in_force');
      return {
        id: clause.id,
        agreementId: clause.agreementId,
        number: clause.number,
        title: clause.title,
        parameter,
        current: approved.reduce<ClauseVersionView | null>((best, version) => (best === null || version.revision > best.revision ? version : best), null),
        draft: views.find(version => version.state === 'draft') ?? null,
        versions: [...views].reverse(),
      };
    }),
    principal: row.principalId ? summary(related.find(item => item.id === row.principalId)!) : null,
    addenda: addenda.map(summary),
    predecessor: row.predecessorId ? summary(related.find(item => item.id === row.predecessorId)!) : null,
    successors: related.filter(item => item.predecessorId === row.id).map(summary),
    parameters: ruleParameters(),
  };
}

/** One agreement with its clauses and their versions, addenda, predecessor and successors, on `on` (today by default). */
export const getAgreement = defineQuery('rules.agreement', async (ctx, input: { id: Id; on?: LocalDate | null }): Promise<AgreementDetail> => agreementDetail(ctx, input.id, input.on ?? null));

/** The agreements (principals and addenda), newest term first, with the choices a new agreement needs. */
export const listAgreements = defineQuery('rules.agreements', async (ctx, input: { on?: LocalDate | null; legalEntityId?: Id | null }): Promise<AgreementsView> => {
  const known = await names(ctx);
  const rows = await ctx.tx.select().from(collectiveAgreement)
    .where(eq(collectiveAgreement.organizationId, ctx.organization.id))
    .orderBy(asc(collectiveAgreement.validFrom), asc(collectiveAgreement.title));
  const scope = await scopeOf(ctx, rows.map(row => row.id));
  const on = input.on ?? todayForAgreement(ctx, scope, known.entities);
  const scopeFor = (row: AgreementRow) => scope.filter(line => line.agreementId === (row.principalId ?? row.id)).map(line => ({ ...line, agreementId: row.id }));
  const agreements = rows
    .filter(row => !input.legalEntityId || scopeFor(row).some(line => line.legalEntityId === input.legalEntityId))
    .map(row => summaryOf(row, scopeFor(row), known, on))
    .reverse();
  const legalEntities: LegalEntityChoice[] = [];
  for (const entity of known.entities.values()) {
    if (entity.deactivatedOn !== null) continue;
    let instruments: readonly AgreementInstrument[] = [];
    try {
      instruments = rulesFor(entity.country, on).instruments;
    }
    catch {
      instruments = [];
    }
    legalEntities.push({
      id: entity.id,
      name: entity.displayName,
      country: entity.country,
      instruments,
      establishments: [...known.establishments.values()]
        .filter(item => item.legalEntityId === entity.id && item.active)
        .map(item => ({ id: item.id, name: establishmentName(item) ?? '' })),
    });
  }
  legalEntities.sort((a, b) => a.name.localeCompare(b.name));
  return { on, agreements, legalEntities };
});
