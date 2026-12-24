import { and, desc, eq, getTableColumns, inArray, isNull, lte } from 'drizzle-orm';
import { z } from 'zod';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { activeOnly } from '../../../kernel/privacy';
import { LocalDate } from '../../../kernel/time';
import { absent, learningManage, learningRecord, refuse } from '../catalogue/access';
import { findRecord } from '../records/records';
import { learningTrainingRecord } from '../records/schema';
import { type Validity, validityOf } from './domain/validity';
import { type CertificationPolicy, certificationCode } from './model';
import { holdingKind, learningCompliance, policiesOn, statutoryCode, statutoryOn } from './policies';
import { learningHolding as t } from './schema';

type Holding = typeof t.$inferSelect;
export type Holder = Pick<Holding, 'personId' | 'relationshipId' | 'legalEntityId'>;
type Terms = Pick<CertificationPolicy, 'scope' | 'prerequisites' | 'refresherGraceDays'> & { validity: Validity };
export const holdingChanged = defineEventType('learning.holding.changed.v1', z.object({ holdingId: Id.schema, relationshipId: Id.schema, certificationCode }));

async function changed(ctx: CommandContext, row: Holding, action: string, reason?: string) {
  const { id, personId, relationshipId, legalEntityId, certificationCode } = row;
  const subject = { kind: holdingKind, id, personId, relationshipId };
  await recordAuditEvent(ctx, { action, subject: { kind: holdingKind, id, personId, employmentRelationshipId: relationshipId, legalEntityId }, reason });
  await publish(ctx, holdingChanged, { subject, legalEntityId, data: { holdingId: id, relationshipId, certificationCode } });
}

export function holdingState(row: Holding, date: LocalDate): 'active' | Holding['transitions'][number]['state'] {
  return row.transitions.filter(entry => entry.on <= date).at(-1)?.state ?? 'active';
}

export async function holdingEvidence(ctx: OperationContext, personIds: readonly Id[], date: LocalDate, excludeRestricted = false) {
  if (!personIds.length) return [];
  const record = learningTrainingRecord;
  const rows = await ctx.tx.select({ holding: t }).from(t).leftJoin(record, and(eq(record.organizationId, t.organizationId), eq(record.supersedesId, t.recordId)))
    .where(and(eq(t.organizationId, ctx.organization.id), inArray(t.personId, [...personIds]), lte(t.from, date), isNull(record.id),
      excludeRestricted ? activeOnly(ctx, { activity: 'learning.certification_evidence', person: t.personId, legalEntity: t.legalEntityId }) : undefined,
      excludeRestricted ? activeOnly(ctx, { activity: 'learning.training_records', person: t.personId, legalEntity: t.legalEntityId }) : undefined))
    .orderBy(desc(t.from), desc(t.anchor), desc(t.id));
  return rows.map(({ holding }) => ({ ...holding, state: holdingState(holding, date) }));
}

export const countsFor = (row: Pick<Holding, 'scope' | 'legalEntityId'>, subject: Holder) => row.scope === 'person' || row.legalEntityId === subject.legalEntityId;

export async function grantHolding(ctx: CommandContext, subject: Holder, input: {
  code: string; terms: Terms; from: LocalDate; completedOn: LocalDate; reused?: LocalDate[]; statedUntil?: LocalDate;
  recordId?: Id; recognitionId?: Id; certificationId?: Id; datasetVersion?: string; refresher?: boolean;
}) {
  const { terms, from, completedOn } = input;
  const { anchor, until } = validityOf(terms.validity, completedOn, input.reused, input.statedUntil);
  if (completedOn > from || (until !== null && until < from) || (terms.validity.kind === 'stated_on_document' && until === null)) refuse('invalid_holding_validity');
  const available = (await holdingEvidence(ctx, [subject.personId], from)).filter(row => countsFor(row, subject));
  if (terms.prerequisites.some(key => !available.some(row => row.certificationCode === key && row.state === 'active' && (!row.until || row.until >= from)))) refuse('certification_prerequisite_missing');
  const prior = available.find(row => row.certificationCode === input.code && row.legalEntityId === subject.legalEntityId && row.state !== 'voided' && (!input.recordId || row.recordId !== input.recordId));
  if (input.refresher && (!prior || (prior.until && LocalDate.addDays(prior.until, terms.refresherGraceDays) < from))) refuse('initial_training_required');
  const [row] = await ctx.tx.insert(t).values({ ...subject, organizationId: ctx.organization.id, certificationCode: input.code,
    certificationId: input.certificationId, datasetVersion: input.datasetVersion, recordId: input.recordId, recognitionId: input.recognitionId,
    renewsId: prior?.id, scope: terms.scope, from, until, anchor, completedOn, transitions: [],
  }).onConflictDoNothing().returning();
  if (row) await changed(ctx, row, 'learning.holding.granted');
  return row;
}

export async function grantFromSealedRecord(ctx: CommandContext, recordId: Id, strict = false, statedUntil?: LocalDate) {
  const record = await findRecord(ctx, recordId);
  if (record.snapshot.outcome !== 'completed' || !record.itemVersionId || !record.sessionId) {
    if (strict) refuse('sealed_training_required');
    return [];
  }
  const source = learningTrainingRecord;
  const [replacement] = await ctx.tx.select({ id: source.id }).from(source).where(and(eq(source.organizationId, ctx.organization.id), eq(source.supersedesId, record.id)));
  if (replacement) {
    if (strict) refuse('training_record_superseded');
    return [];
  }
  const granted = [];
  for (const policy of (await policiesOn(ctx, record.completedOn)).values()) {
    const grant = policy.policy.grants.find(item => item.itemVersionId === record.itemVersionId);
    if (!grant) continue;
    if (policy.policy.deliveryConstraint === 'in_person_only' && record.snapshot.distanceMinutes > 0) continue;
    if (policy.policy.validity.kind === 'stated_on_document' && !statedUntil) continue;
    const row = await grantHolding(ctx, { personId: record.personId, relationshipId: record.relationshipId, legalEntityId: record.legalEntityId }, {
      code: policy.code, certificationId: policy.id, terms: policy.policy, from: record.completedOn, completedOn: record.completedOn,
      recordId, refresher: grant.kind === 'refresher', statedUntil,
    });
    if (row) granted.push(row);
  }
  return granted;
}

export const grantFromRecord = defineCommand('learning.grantFromRecord', async (ctx, input: { recordId: Id; statedUntil?: LocalDate }) => {
  const record = await findRecord(ctx, input.recordId);
  await authorize(ctx, { capability: learningRecord, subject: record, classes: ['development'] });
  const rows = await grantFromSealedRecord(ctx, input.recordId, true, input.statedUntil);
  if (!rows.length) refuse('no_certification_grant');
  return rows;
});

function transition(state: 'suspended' | 'voided') {
  return defineCommand(state === 'suspended' ? 'learning.suspendHolding' : 'learning.voidHolding', async (ctx, input: { id: Id; on: LocalDate; reason: string }) => {
    const where = and(eq(t.organizationId, ctx.organization.id), eq(t.id, input.id));
    const [row] = await ctx.tx.select().from(t).where(where).for('update');
    if (!row) absent('learning_holding');
    await authorize(ctx, { capability: learningManage, subject: row, classes: ['development'] });
    ctx.expectVersion(row.version);
    const reason = input.reason.trim();
    const previous = row.transitions.at(-1);
    if (!reason || input.on < row.from || (previous && (input.on < previous.on || previous.state === 'voided' || previous.state === state))) refuse('invalid_holding_transition');
    const [updated] = await ctx.tx.update(t).set({ transitions: [...row.transitions, { state, on: input.on }], version: row.version + 1 }).where(where).returning();
    await changed(ctx, updated!, `learning.holding.${state}`, reason);
    return updated!;
  });
}

export const suspendHolding = transition('suspended');
export const voidHolding = transition('voided');

export const holdings = defineQuery('learning.holdings', async (ctx, input: { personId: Id; date: LocalDate }) => {
  const record = learningTrainingRecord;
  const rows = await readWithAccess(ctx, { capability: learningCompliance, subjectKind: holdingKind, tables: t, logAllClasses: true,
    subject: { person: t.personId, relationship: t.relationshipId, legalEntity: t.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(t), ...select }).from(t)
      .leftJoin(record, and(eq(record.organizationId, t.organizationId), eq(record.supersedesId, t.recordId)))
      .where(and(where, eq(t.organizationId, ctx.organization.id), eq(t.personId, input.personId), lte(t.from, input.date), isNull(record.id)))
      .orderBy(desc(t.from), desc(t.id)),
  });
  return rows.flatMap(({ accessHidden, allowedBy, ...row }) => accessHidden.length || !row.transitions ? [] : [{ ...row, state: holdingState(row as Holding, input.date) }]);
});

export async function certificationTerms(ctx: OperationContext, subject: Holder, code: string, date: LocalDate) {
  if (statutoryCode(code)) {
    const reading = await statutoryOn(ctx, subject.legalEntityId, date);
    const rules = reading.status === 'found' && Object.hasOwn(reading.content.certifications, code) ? reading.content.certifications[code] : undefined;
    if (!rules || reading.status !== 'found') refuse('unknown_certification');
    if (reading.content.review !== 'reviewed' || rules.minimumMinutes === null || rules.deliveryConstraint === null) refuse('statutory_certification_needs_review');
    const validity: Validity = rules.validityMonths === null ? { kind: 'none' } : { kind: 'duration', months: rules.validityMonths };
    return { terms: { validity, scope: 'employer' as const, prerequisites: [], refresherGraceDays: 0, deliveryConstraint: rules.deliveryConstraint }, minimumMinutes: rules.minimumMinutes, datasetVersion: reading.pin.version };
  }
  const policy = (await policiesOn(ctx, date)).get(code);
  if (!policy) refuse('unknown_certification');
  return { terms: policy.policy, certificationId: policy.id, minimumMinutes: 0 };
}
