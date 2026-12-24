/**
 * Individual Agreements (ADR 0005, item 6): a value of a Rule Parameter agreed in writing between
 * the employer and one Employment Relationship, where the law allows it (in Brazil, an hour bank of
 * up to six months, CLT art. 59, §5º). It is backed by an Acceptance (documents module) that
 * carries the agreed value: the value is read from that Evidence, never typed in, and the Country
 * Pack checks it against the law on the first day. The values over time are a Timeline per
 * relationship and parameter; the resolver reads it as one more source.
 */
import { and, eq, isNull } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { authorize, readWithAccess } from '../access';
import { acceptanceEvidence } from '../documents';
import { HuvelaError } from '../errors';
import { type CommandContext, defineCommand, defineQuery } from '../http';
import { type Id, defineSubjectKind, deterministicId } from '../ids';
import { people } from '../people-port';
import { getLegalEntity } from '../structure';
import { Instant, type LocalDate } from '../time';
import { defineTimeline } from '../timeline';
import { refuseAgreement } from './agreements';
import type { Candidate, RuleParameter } from './domain/decide';
import { type RuleValue, decodeRuleValue, encodeRuleValue, ruleValueKey } from './domain/values';
import { type CandidateSource, ruleParameter } from './registry';
import { checkAgainstLaw } from './resolver';
import { individualAgreement } from './schema';
import { reportResolutionWrite } from './stream';

export const individualAgreementKind = defineSubjectKind('individual_agreement');

const MANAGE: PermissionCode = 'huvela.agreements.manage';
const VIEW: PermissionCode = 'huvela.agreements.view';

type Row = typeof individualAgreement.$inferSelect;

/** The Timeline subject of one relationship and one parameter. */
const subjectOf = (relationshipId: Id, parameterKey: string) => deterministicId('rules.individual_agreement', `${relationshipId}:${parameterKey}`);

/** The agreed values over time. Audit actions `rules.individual_agreement.changed` and `.corrected`. */
export const individualTimeline = defineTimeline({
  name: 'rules.individual_agreement',
  table: individualAgreement,
  subject: individualAgreementKind,
  anchors: async (ctx, subjectId) => {
    const [row] = await ctx.tx.select().from(individualAgreement)
      .where(and(eq(individualAgreement.organizationId, ctx.organization.id), eq(individualAgreement.subjectId, subjectId)))
      .limit(1);
    return row ? { legalEntityId: row.legalEntityId, personId: row.personId, employmentRelationshipId: row.relationshipId } : {};
  },
});

export interface IndividualAgreementInput {
  readonly relationshipId: Id;
  readonly parameterKey: string;
  /** The first day the agreed value holds: not before the Acceptance. */
  readonly from: LocalDate;
  /** The Acceptance that carries the agreed value. */
  readonly acceptanceId: Id;
  readonly note?: string | null;
}

export interface IndividualAgreementView {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly personName: string | null;
  readonly legalEntityId: Id;
  readonly parameter: RuleParameter | null;
  readonly value?: RuleValue | null;
  readonly acceptanceId: Id | null;
  readonly note?: string | null;
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

/** The pack's verdict on an agreed value: a value outside the law's limit for an individual agreement is refused. */
function checkWithPack(parameter: RuleParameter, entity: { id: Id; country: string }, from: LocalDate, value: RuleValue): void {
  const proposed: Candidate = {
    id: 'individual_agreement:proposed',
    source: 'individual_agreement',
    value,
    validFrom: from,
    validTo: null,
    origin: { labelKey: 'huvela.agreements.sources.individual_agreement', label: null, reference: null, pin: null, recordId: null, versionId: null, recordedAt: null },
    facts: {},
  };
  const decision = checkAgainstLaw({ parameter, legalEntity: entity, date: from, candidate: proposed });
  if (decision.status === 'unsupported') throw refuseAgreement('domain_rule_violated', 'unsupported_parameter', 'parameterKey');
  const failed = decision.floorChecks.find(check => check.candidateId === proposed.id && !check.passed);
  if (failed) {
    const rule = failed.mismatch ? 'unit_mismatch' : failed.bound === 'minimum' ? 'below_floor' : 'above_maximum';
    throw refuseAgreement('domain_rule_violated', rule, 'acceptanceId', {
      limit: ruleValueKey(failed.limit),
      reference: failed.reference,
    });
  }
}

/** Writes the agreed value from a date. The caller has checked access and the Acceptance. */
export async function writeIndividualAgreement(ctx: CommandContext, input: {
  relationshipId: Id;
  personId: Id;
  legalEntityId: Id;
  parameter: RuleParameter;
  from: LocalDate;
  value: RuleValue;
  acceptanceId: Id;
  note: string | null;
}): Promise<Id> {
  const entry = await individualTimeline.change(ctx, {
    subjectId: subjectOf(input.relationshipId, input.parameter.key),
    from: input.from,
    value: {
      relationshipId: input.relationshipId,
      personId: input.personId,
      legalEntityId: input.legalEntityId,
      parameterKey: input.parameter.key,
      value: encodeRuleValue(input.value),
      acceptanceId: input.acceptanceId,
      note: input.note,
    },
  });
  await reportResolutionWrite(ctx, { subjectId: input.relationshipId, from: entry.from, to: entry.to, kind: 'individual_agreement', id: entry.id });
  return entry.id;
}

/**
 * Records an individual agreement for a relationship and a Rule Parameter from a date, reading the
 * agreed value from the Acceptance that carries it. The Acceptance must be the relationship's
 * Person's, carry a value of the parameter's type and come before the first day; the Country Pack
 * refuses a value outside the law's limit for an individual agreement.
 */
export const recordIndividualAgreement = defineCommand('rules.recordIndividualAgreement', async (ctx, input: IndividualAgreementInput): Promise<IndividualAgreementView> => {
  const parameter = ruleParameter(input.parameterKey);
  const facts = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!facts) throw new HuvelaError('not_found', { params: { subject: 'employment_relationship' }, message: 'rules: no relationship' });
  await authorize(ctx, { capability: MANAGE, subject: { personId: facts.personId, relationshipId: facts.relationshipId, legalEntityId: facts.legalEntityId }, classes: ['employment'] });
  const evidence = await acceptanceEvidence(ctx, { acceptanceId: input.acceptanceId });
  if (evidence.personId !== facts.personId) throw refuseAgreement('domain_rule_violated', 'acceptance_of_another_person', 'acceptanceId');
  if (evidence.agreedValue === null) throw refuseAgreement('domain_rule_violated', 'acceptance_without_value', 'acceptanceId');
  let value: RuleValue;
  try {
    value = decodeRuleValue(parameter.type, evidence.agreedValue.trim().replace(',', '.'));
  }
  catch {
    throw refuseAgreement('domain_rule_violated', 'acceptance_value_type', 'acceptanceId');
  }
  const entity = await getLegalEntity(ctx, { id: facts.legalEntityId });
  if (input.from < Instant.inZone(Instant.parse(evidence.acceptedAt), entity.timeZone).date) throw refuseAgreement('domain_rule_violated', 'before_acceptance', 'from');
  if (input.from < facts.start) throw refuseAgreement('domain_rule_violated', 'before_relationship', 'from');
  checkWithPack(parameter, entity, input.from, value);
  const note = input.note?.trim() || null;
  const id = await writeIndividualAgreement(ctx, {
    relationshipId: facts.relationshipId,
    personId: facts.personId,
    legalEntityId: facts.legalEntityId,
    parameter,
    from: input.from,
    value,
    acceptanceId: input.acceptanceId,
    note,
  });
  const names = await people(ctx).displayNames(ctx, { personIds: [facts.personId], purpose: 'everyday' });
  return {
    id,
    relationshipId: facts.relationshipId,
    personId: facts.personId,
    personName: names.get(facts.personId) ?? null,
    legalEntityId: facts.legalEntityId,
    parameter,
    value,
    acceptanceId: input.acceptanceId,
    note,
    from: input.from,
    to: null,
  };
});

const parameterOrNull = (key: string): RuleParameter | null => {
  try {
    return ruleParameter(key);
  }
  catch {
    return null;
  }
};

/** The individual agreements the viewer may read, believed now, newest first; values only for a reader of the employment class. */
export const listIndividualAgreements = defineQuery('rules.individualAgreements', async (ctx, _input: Record<string, never>): Promise<readonly IndividualAgreementView[]> => {
  const rows = await readWithAccess<Row>(ctx, {
    capability: VIEW,
    subjectKind: individualAgreementKind,
    subject: { person: individualAgreement.personId, relationship: individualAgreement.relationshipId, legalEntity: individualAgreement.legalEntityId },
    tables: individualAgreement,
    query: ({ where, select }) => ctx.tx.select({ ...selectAll, ...select }).from(individualAgreement).where(and(
      eq(individualAgreement.organizationId, ctx.organization.id),
      isNull(individualAgreement.supersededAt),
      where,
    )) as unknown as Promise<Row[]>,
  });
  const personIds = [...new Set(rows.map(row => row.personId).filter((value): value is Id => typeof value === 'string'))];
  const names = personIds.length === 0 ? new Map<Id, string>() : await people(ctx).displayNames(ctx, { personIds, purpose: 'everyday' });
  return rows
    .filter(row => row.value !== null || row.accessHidden.includes('value'))
    .map((row) => {
      const parameter = parameterOrNull(row.parameterKey ?? '');
      return {
        id: row.id,
        relationshipId: row.relationshipId!,
        personId: row.personId!,
        personName: names.get(row.personId!) ?? null,
        legalEntityId: row.legalEntityId!,
        parameter,
        ...(row.accessHidden.includes('value') ? {} : { value: row.value && parameter ? decodeRuleValue(parameter.type, row.value) : null }),
        acceptanceId: row.acceptanceId ?? null,
        ...(row.accessHidden.includes('note') ? {} : { note: row.note ?? null }),
        from: row.validFrom!,
        to: row.validTo ?? null,
      };
    })
    .sort((a, b) => b.from.localeCompare(a.from));
});

const selectAll = {
  id: individualAgreement.id,
  validFrom: individualAgreement.validFrom,
  validTo: individualAgreement.validTo,
  relationshipId: individualAgreement.relationshipId,
  personId: individualAgreement.personId,
  legalEntityId: individualAgreement.legalEntityId,
  parameterKey: individualAgreement.parameterKey,
  value: individualAgreement.value,
  acceptanceId: individualAgreement.acceptanceId,
  note: individualAgreement.note,
};

/** The relationship's individual agreement for the parameter, as in force (or as known) on the date. */
export const individualAgreementSource: CandidateSource = {
  name: 'rules.individual_agreement',
  async gather(ctx, request, reads) {
    if (request.relationshipId === null) return { candidates: [], readings: [] };
    const subjectId = subjectOf(request.relationshipId, request.parameter.key);
    const reading = reads
      ? await reads.at(individualTimeline, subjectId, request.date, request.asKnownAt)
      : await individualTimeline.at(ctx, {
          subjectId,
          date: request.date,
          ...(request.asKnownAt ? { asKnownAt: request.asKnownAt } : {}),
        });
    if (reading.state === 'unknown' || reading.value.value === null) return { candidates: [], readings: [reading] };
    return { readings: [reading], candidates: [{
      id: `individual_agreement:${reading.id}`,
      source: 'individual_agreement',
      value: decodeRuleValue(request.parameter.type, reading.value.value),
      validFrom: reading.from,
      validTo: reading.to,
      origin: {
        labelKey: 'huvela.agreements.sources.individual_agreement',
        label: null,
        reference: reading.value.note ?? null,
        pin: null,
        recordId: reading.value.acceptanceId ?? null,
        versionId: reading.id,
        recordedAt: reading.recordedAt,
      },
      facts: {},
    }] };
  },
};
