/**
 * Company Policies (ADR 0005): a rule the employer sets for itself, one per Legal Entity and Rule
 * Parameter, whose value changes over time as a Timeline. A new version is validated by the Country
 * Pack serving the Legal Entity on its effective date: a value outside the legal limit is refused.
 * For a qualified parameter a version may hold rows (a value per Job, per hours band), each checked
 * with its own qualifiers. The policy feeds the resolver as one candidate source; it never becomes
 * a collective duty and never holds a formula. Every version written is reported to the stream
 * `rules.resolution` for the Legal Entity.
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, defineSubjectKind } from '../ids';
import { type LegalEntityView, getLegalEntity, listLegalEntities } from '../structure';
import { type Instant, type LocalDate, today } from '../time';
import { defineTimeline } from '../timeline';
import type { OfferedCandidate, RuleParameter } from './domain/decide';
import { type QualifierValues, type RuleEntry, decodeRuleEntry, encodeRuleEntry, isQualifiedRows, parseRuleEntry } from './domain/qualifiers';
import { type RuleValue, ruleValueKey } from './domain/values';
import { type CandidateSource, ruleParameter, ruleParameters } from './registry';
import { type Resolution, checkAgainstLaw, resolveForLegalEntity } from './resolver';
import { companyPolicy, companyPolicyVersion } from './schema';
import { reportResolutionWrite } from './stream';

export const companyPolicyKind = defineSubjectKind('company_policy');

type PolicyRow = typeof companyPolicy.$inferSelect;

async function legalEntityOf(ctx: OperationContext, id: Id): Promise<{ legalEntityId?: Id }> {
  const [row] = await ctx.tx.select({ legalEntityId: companyPolicy.legalEntityId }).from(companyPolicy)
    .where(and(eq(companyPolicy.organizationId, ctx.organization.id), eq(companyPolicy.id, id)));
  return row ? { legalEntityId: row.legalEntityId } : {};
}

/** The values of a Company Policy over time. Its audit actions are `rules.company_policy.changed` and `.corrected`. */
export const companyPolicyTimeline = defineTimeline({
  name: 'rules.company_policy',
  table: companyPolicyVersion,
  subject: companyPolicyKind,
  anchors: legalEntityOf,
});

/** A typed refusal that names the input field, so a form marks it. */
function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: string | null, params: Record<string, string> = {}): HuvelaError {
  const i18nKey = `huvela.rules.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `rules: ${rule}`,
    details: field ? { issues: [{ path: [field], code: rule, message: i18nKey }] } : { rule },
  });
}

const optionalText = (value: string | null | undefined): string | null => {
  const text = value?.trim() ?? '';
  return text.length === 0 ? null : text;
};

export interface CompanyPolicyInput {
  readonly legalEntityId: Id;
  readonly parameterKey: string;
  /** The day the value takes effect. */
  readonly from: LocalDate;
  /**
   * In the parameter's wire form (a decimal string for a rate, `{ amount, currency, unit }` for
   * money); for a qualified parameter also `{ rows: [{ qualifiers, value }] }`. `null` withdraws
   * the policy from `from`.
   */
  readonly value: RuleEntry | null;
  readonly note?: string | null;
  /** A Correction of what was recorded from `from`, instead of a Change; it needs a reason. */
  readonly correction?: boolean;
  readonly reason?: string | null;
}

/** One version of a Company Policy's value. */
export interface CompanyPolicyValue {
  /** One value, or the rows of a qualified parameter. */
  readonly value: RuleEntry | null;
  readonly note: string | null;
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

export interface CompanyPolicyView {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly legalEntityName: string;
  readonly country: string;
  readonly pack: string;
  readonly parameter: RuleParameter;
  readonly version: number;
  /** The date `current` was read on. */
  readonly on: LocalDate;
  /** The value in force on `on`; `null` before the first version or after a withdrawal. */
  readonly current: CompanyPolicyValue | null;
}

export interface CompanyPolicyHistoryRow extends CompanyPolicyValue {
  readonly id: Id;
  readonly kind: 'change' | 'correction';
  readonly reason: string | null;
  readonly recordedAt: Instant;
}

export interface CompanyPolicyDetail extends CompanyPolicyView {
  readonly history: readonly CompanyPolicyHistoryRow[];
  /** What the policy yields on `on` for the Legal Entity, against the law: the provenance display reads it. */
  readonly outcome: Resolution;
}

export interface CompanyPoliciesView {
  /** The registered Rule Parameters, the choices of a new policy. */
  readonly parameters: readonly RuleParameter[];
  readonly policies: readonly CompanyPolicyView[];
}

async function findPolicy(ctx: OperationContext, legalEntityId: Id, parameterKey: string, options: { lock?: boolean } = {}): Promise<PolicyRow | null> {
  const query = ctx.tx.select().from(companyPolicy)
    .where(and(
      eq(companyPolicy.organizationId, ctx.organization.id),
      eq(companyPolicy.legalEntityId, legalEntityId),
      eq(companyPolicy.parameterKey, parameterKey),
    ));
  const [row] = await (options.lock ? query.for('update') : query);
  return row ?? null;
}

async function policyById(ctx: OperationContext, id: Id): Promise<PolicyRow> {
  const [row] = await ctx.tx.select().from(companyPolicy)
    .where(and(eq(companyPolicy.organizationId, ctx.organization.id), eq(companyPolicy.id, id)));
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'company_policy' }, message: 'rules: no company policy' });
  return row;
}

/** The pack's verdict on one proposed value (a row of a qualified one with its qualifiers): refused when outside a legal limit or when nothing can validate it. */
function checkValueWithPack(parameter: RuleParameter, entity: LegalEntityView, from: LocalDate, value: RuleValue, row: { index: number; qualifiers: QualifierValues } | null): void {
  const proposed: OfferedCandidate = {
    id: 'company_policy:proposed',
    source: 'company_policy',
    value,
    validFrom: from,
    validTo: null,
    origin: { labelKey: 'huvela.rules.sources.company_policy', label: entity.displayName, reference: null, pin: null, recordId: null, versionId: null, recordedAt: null },
    facts: {},
  };
  const decision = checkAgainstLaw({ parameter, legalEntity: entity, date: from, candidate: proposed, qualifiers: row?.qualifiers ?? {} });
  if (decision.status === 'unsupported') {
    throw new HuvelaError('unsupported', {
      i18nKey: 'huvela.rules.errors.unsupported_parameter',
      params: { pack: entity.pack, date: from },
      message: `rules: pack ${entity.pack} has no rules for ${parameter.key} on ${from}`,
    });
  }
  if (decision.status === 'stale_dataset') {
    throw new HuvelaError('stale_dataset', {
      i18nKey: 'huvela.rules.errors.stale_dataset',
      params: { release: decision.stale!.release, coverageUntil: decision.stale!.coverageUntil },
      message: `rules: the dataset ${decision.stale!.key} is not covered on ${from}`,
    });
  }
  const field = row === null ? 'value' : `value.rows.${row.index}.value`;
  const failed = decision.floorChecks.find(check => check.candidateId === proposed.id && !check.passed);
  if (failed?.mismatch) throw refuse('domain_rule_violated', 'unit_mismatch', field, { limit: ruleValueKey(failed.limit), reference: failed.reference });
  if (failed) {
    throw refuse('domain_rule_violated', failed.bound === 'minimum' ? 'below_floor' : 'above_maximum', field, {
      limit: ruleValueKey(failed.limit),
      reference: failed.reference,
    });
  }
}

/** The pack's verdict on a proposed entry: one value, or each row with its own qualifiers. */
function checkWithPack(parameter: RuleParameter, entity: LegalEntityView, from: LocalDate, entry: RuleEntry): void {
  if (!isQualifiedRows(entry)) {
    checkValueWithPack(parameter, entity, from, entry, null);
    return;
  }
  entry.rows.forEach((row, index) => checkValueWithPack(parameter, entity, from, row.value, { index, qualifiers: row.qualifiers }));
}

/**
 * Sets a Company Policy's value from a date: creates the policy on its first version, validates the
 * value with the Country Pack serving the Legal Entity, and records a Change (or, with `correction`
 * and a reason, a Correction). Send the policy's `version` as the expected version (0 for a new
 * one); a stale one is `version_conflict`.
 */
export const setCompanyPolicy = defineCommand('rules.setCompanyPolicy', async (ctx, input: CompanyPolicyInput): Promise<CompanyPolicyDetail> => {
  const parameter = ruleParameter(input.parameterKey);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const value = input.value === null ? null : parseRuleEntry(parameter, input.value);
  const reason = optionalText(input.reason);
  if (input.correction && !reason) throw refuse('invalid_input', 'reason_required', 'reason');
  if (value !== null) checkWithPack(parameter, entity, input.from, value);

  let row = await findPolicy(ctx, entity.id, parameter.key, { lock: true });
  ctx.expectVersion(row?.version ?? 0);
  if (!row && value === null) throw refuse('domain_rule_violated', 'nothing_to_withdraw', 'value');
  if (!row) {
    const [created] = await ctx.tx.insert(companyPolicy)
      .values({ organizationId: ctx.organization.id, legalEntityId: entity.id, parameterKey: parameter.key })
      .returning();
    row = created!;
    await recordAuditEvent(ctx, {
      action: 'rules.company_policy.created',
      subject: { kind: companyPolicyKind, id: row.id, legalEntityId: entity.id },
      changes: [{ table: companyPolicy, id: row.id, fields: [{ column: companyPolicy.parameterKey, to: parameter.key }] }],
    });
  }
  else {
    await ctx.tx.update(companyPolicy).set({ version: sql`${companyPolicy.version} + 1` }).where(eq(companyPolicy.id, row.id));
  }
  const entry = { value: value === null ? null : encodeRuleEntry(value), note: optionalText(input.note) };
  const written = input.correction
    ? await companyPolicyTimeline.correct(ctx, { subjectId: row.id, from: input.from, value: entry, reason: reason! })
    : await companyPolicyTimeline.change(ctx, { subjectId: row.id, from: input.from, value: entry, reason: reason ?? undefined });
  await reportResolutionWrite(ctx, { subjectId: entity.id, from: written.from, to: written.to, kind: 'company_policy_version', id: written.id });
  return detailOf(ctx, await policyById(ctx, row.id), entity, input.from);
});

type StoredVersion = { value: { value: string | null; note: string | null }; from: LocalDate; to: LocalDate | null };

const valueOf = (parameter: RuleParameter, entry: StoredVersion): CompanyPolicyValue => ({
  value: entry.value.value === null ? null : decodeRuleEntry(parameter, entry.value.value),
  note: entry.value.note ?? null,
  from: entry.from,
  to: entry.to,
});

async function viewOf(ctx: OperationContext, row: PolicyRow, entity: LegalEntityView, on: LocalDate): Promise<CompanyPolicyView> {
  const parameter = ruleParameter(row.parameterKey);
  const reading = await companyPolicyTimeline.at(ctx, { subjectId: row.id, date: on });
  const current = reading.state === 'known' && reading.value.value !== null ? valueOf(parameter, reading) : null;
  return {
    id: row.id,
    legalEntityId: entity.id,
    legalEntityName: entity.displayName,
    country: entity.country,
    pack: entity.pack,
    parameter,
    version: row.version,
    on,
    current,
  };
}

async function detailOf(ctx: OperationContext, row: PolicyRow, entity: LegalEntityView, on: LocalDate): Promise<CompanyPolicyDetail> {
  const view = await viewOf(ctx, row, entity, on);
  const history = await companyPolicyTimeline.history(ctx, { subjectId: row.id });
  return {
    ...view,
    history: history.rows.map(entry => ({
      ...valueOf(view.parameter, entry),
      id: entry.id,
      kind: entry.kind,
      reason: entry.reason,
      recordedAt: entry.recordedAt,
    })).reverse(),
    outcome: await resolveForLegalEntity(ctx, { parameter: view.parameter, legalEntity: entity, date: on }),
  };
}

/** The Company Policies, of one Legal Entity or all, each with its value on `on` (today in the entity's zone by default). */
export const listCompanyPolicies = defineQuery('rules.companyPolicies', async (ctx, input: { legalEntityId?: Id | null; on?: LocalDate | null }): Promise<CompanyPoliciesView> => {
  const entities = new Map((await listLegalEntities(ctx, { includeInactive: true })).map(entity => [entity.id, entity]));
  const rows = await ctx.tx.select().from(companyPolicy)
    .where(input.legalEntityId
      ? and(eq(companyPolicy.organizationId, ctx.organization.id), eq(companyPolicy.legalEntityId, input.legalEntityId))
      : eq(companyPolicy.organizationId, ctx.organization.id))
    .orderBy(asc(companyPolicy.parameterKey), asc(companyPolicy.id));
  const policies: CompanyPolicyView[] = [];
  for (const row of rows) {
    const entity = entities.get(row.legalEntityId);
    if (!entity) continue;
    policies.push(await viewOf(ctx, row, entity, input.on ?? today(ctx.clock, entity.timeZone)));
  }
  policies.sort((a, b) => a.legalEntityName.localeCompare(b.legalEntityName) || a.parameter.key.localeCompare(b.parameter.key));
  return { parameters: ruleParameters(), policies };
});

/** One Company Policy with its history and its outcome on `on` (today in the entity's zone by default). */
export const getCompanyPolicy = defineQuery('rules.companyPolicy', async (ctx, input: { id: Id; on?: LocalDate | null }): Promise<CompanyPolicyDetail> => {
  const row = await policyById(ctx, input.id);
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  return detailOf(ctx, row, entity, input.on ?? today(ctx.clock, entity.timeZone));
});

/**
 * The Company Policy as a candidate source: the Legal Entity's policy for the parameter, as in
 * force (or as known) on the date, with the reading it came from (also when it yields nothing).
 */
export const companyPolicySource: CandidateSource = {
  name: 'rules.company_policy',
  async gather(ctx, request, reads) {
    const find = () => findPolicy(ctx, request.legalEntityId, request.parameter.key);
    const row = await (reads ? reads.once(['company-policy', request.legalEntityId, request.parameter.key], find) : find());
    if (!row) return { candidates: [], readings: [] };
    const reading = reads
      ? await reads.at(companyPolicyTimeline, row.id, request.date, request.asKnownAt)
      : await companyPolicyTimeline.at(ctx, { subjectId: row.id, date: request.date, asKnownAt: request.asKnownAt ?? undefined });
    if (reading.state === 'unknown' || reading.value.value === null) return { candidates: [], readings: [reading] };
    return { readings: [reading], candidates: [{
      id: `company_policy:${reading.id}`,
      source: 'company_policy',
      value: decodeRuleEntry(request.parameter, reading.value.value),
      validFrom: reading.from,
      validTo: reading.to,
      origin: {
        labelKey: 'huvela.rules.sources.company_policy',
        label: null,
        reference: reading.value.note ?? null,
        pin: null,
        recordId: row.id,
        versionId: reading.id,
        recordedAt: reading.recordedAt,
      },
      facts: {},
    }] };
  },
};
