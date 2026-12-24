import { and, desc, eq, gt, inArray, isNull, lte } from 'drizzle-orm';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { reportWrite } from '../../../kernel/periods';
import { LocalDate } from '../../../kernel/time';
import { benefitsContinuationOffer as c } from '../continuation/schema';
import { lastChange } from '../enrolments/enrolments';
import { benefitsEnrolment as e } from '../enrolments/schema';
import { type BenefitPeriod, estimate, parseBenefitPeriod } from '../entitlements/entitlements';
import { plansOn } from '../plans/plans';
import { MANAGE, SELF, VIEW, providerFileKind, refuse, requirePermission } from '../shared';
import { benefitCreditStream } from './input-facts';
import { benefitsCreditSnapshot as credit, benefitsProviderFile as f, benefitsProviderInstruction as i } from './schema';

type File = typeof f.$inferSelect;
type Enrolment = typeof e.$inferSelect;
const fileMatch = (ctx: OperationContext, id: Id) => and(eq(f.organizationId, ctx.organization.id), eq(f.id, id));
const instructionMatch = (ctx: OperationContext, id: Id) => and(eq(i.organizationId, ctx.organization.id), eq(i.id, id));
const enrolmentJoin = and(eq(e.organizationId, i.organizationId), eq(e.id, i.enrolmentId));
const auditSubject = (file: File) => ({ kind: providerFileKind, id: file.id, legalEntityId: file.legalEntityId });

function actor(ctx: CommandContext): string {
  if (ctx.actor.kind !== 'user') throw refuse('no_access', 'provider_action_requires_actor');
  return ctx.actor.userId;
}

async function fileForUpdate(ctx: CommandContext, id: Id) {
  requirePermission(ctx, MANAGE);
  const [file] = await ctx.tx.select().from(f).where(fileMatch(ctx, id)).for('update');
  if (!file) throw refuse('not_found', 'provider_file_not_found');
  return file;
}

async function authorizeEnrolment(ctx: CommandContext, row: Enrolment, dependant?: Id | null) {
  await authorize(ctx, { capability: MANAGE, subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
    classes: dependant ? ['payroll_financial', 'personal_identity'] : ['payroll_financial'] });
}

const instructionsOf = (ctx: OperationContext, fileId: Id) => ctx.tx.select({ instruction: i, enrolment: e }).from(i).innerJoin(e, enrolmentJoin)
  .where(and(eq(i.organizationId, ctx.organization.id), eq(i.fileId, fileId))).orderBy(i.id);

export const prepareProviderFile = defineCommand('benefits.prepareProviderFile', async (ctx, input: {
  providerId: Id; cutoff: LocalDate; enrolmentIds: readonly Id[]; creditPeriod?: BenefitPeriod; continuationOfferId?: Id;
}) => {
  requirePermission(ctx, MANAGE);
  const preparedBy = actor(ctx);
  const cutoff = LocalDate.parse(input.cutoff);
  const period = input.creditPeriod && parseBenefitPeriod(input.creditPeriod);
  if (period && (period.from !== LocalDate.startOfMonth(period.from) || period.to !== LocalDate.endOfMonth(period.from))) {
    throw refuse('invalid_input', 'invalid_credit_period');
  }
  const ids = [...new Set(input.enrolmentIds)];
  if (input.continuationOfferId && (period || ids.length !== 1)) throw refuse('invalid_input', 'invalid_continuation_batch');
  if (ids.length === 0 || ids.length > 250) throw refuse('invalid_input', 'invalid_provider_batch');
  const org = ctx.organization.id;
  const rows = await ctx.tx.select().from(e).where(and(eq(e.organizationId, org), inArray(e.id, ids))).orderBy(e.id).for('update');
  const [first] = rows;
  if (!first || ids.length !== rows.length || rows.some(row => row.legalEntityId !== first.legalEntityId)) throw refuse('invalid_input', 'invalid_provider_batch');
  const instructions: Omit<typeof i.$inferInsert, 'fileId'>[] = [];
  for (const row of rows) {
    await authorizeEnrolment(ctx, row);
    if (row.requestState !== 'approved' || row.from > (period?.to ?? cutoff)) throw refuse('domain_rule_violated', 'invalid_provider_enrolment');
    const [continuation] = input.continuationOfferId
      ? await ctx.tx.select().from(c)
          .where(and(eq(c.organizationId, org), eq(c.id, input.continuationOfferId), eq(c.enrolmentId, row.id)))
      : [];
    if (input.continuationOfferId && (!continuation || continuation.state !== 'accepted' || !continuation.answeredOn || continuation.answeredOn > cutoff
      || !continuation.coverageUntil || continuation.coverageUntil < cutoff)) throw refuse('domain_rule_violated', 'continuation_not_ready');
    const [plan] = await plansOn(ctx, { planId: row.planId, legalEntityId: row.legalEntityId, date: continuation?.endedOn ?? cutoff });
    if (!plan || plan.terms.providerId !== input.providerId) throw refuse('invalid_input', 'wrong_provider');
    if (continuation) {
      const change = await lastChange(ctx, row.id, continuation.endedOn);
      instructions.push({ organizationId: org, enrolmentId: row.id, enrolmentVersion: row.version, kind: 'continuation',
        requestedOn: LocalDate.addDays(continuation.endedOn, 1), option: change?.option ?? row.option,
        continuationOfferId: continuation.id, coverageUntil: continuation.coverageUntil, state: 'in_file' } as const);
      continue;
    }
    if (period) {
      const change = await lastChange(ctx, row.id, period.from);
      instructions.push({ organizationId: org, enrolmentId: row.id, enrolmentVersion: row.version, kind: 'credit_order', requestedOn: period.from,
        option: change?.option ?? row.option, periodFrom: period.from, periodTo: period.to, state: 'in_file' } as const);
      continue;
    }
    const [prior] = await ctx.tx.select({ id: i.id }).from(i).where(and(eq(i.organizationId, org), eq(i.enrolmentId, row.id), eq(i.enrolmentVersion, row.version),
      isNull(i.periodFrom), isNull(i.continuationOfferId)));
    if (prior) throw refuse('domain_rule_violated', 'instruction_already_prepared');
    const change = await lastChange(ctx, row.id);
    if (change && change.from > cutoff) throw refuse('domain_rule_violated', 'future_change_pending');
    const changeKind = change?.kind;
    const dependant = changeKind === 'dependant_add' || changeKind === 'dependant_remove';
    if (dependant) await authorizeEnrolment(ctx, row, change?.designationId);
    const kind = dependant ? changeKind : change?.participation === 'ended' ? 'exclusion' : changeKind === 'option_change' ? 'option_change' : 'inclusion';
    if (change?.participation === 'suspended') throw refuse('domain_rule_violated', 'invalid_provider_enrolment');
    instructions.push({ organizationId: org, enrolmentId: row.id, enrolmentVersion: row.version, kind, requestedOn: change?.from ?? row.from,
      option: change?.option ?? row.option, designationId: dependant ? change?.designationId ?? null : null, state: 'in_file' } as const);
  }
  const [file] = await ctx.tx.insert(f).values({ organizationId: org, providerId: input.providerId, legalEntityId: first.legalEntityId,
    cutoff, preparedBy, state: 'prepared' }).returning();
  const saved = await ctx.tx.insert(i).values(instructions.map(item => ({ ...item, fileId: file!.id }))).onConflictDoNothing().returning();
  if (saved.length !== instructions.length) throw refuse('domain_rule_violated', 'instruction_already_prepared');
  await recordAuditEvent(ctx, { action: 'benefits.provider_file.prepared', subject: auditSubject(file!), changes: [
    { table: f, id: file!.id, fields: [f.state, f.cutoff] }, ...saved.map(row => ({ table: i, id: row.id, fields: [i.kind, i.state, i.requestedOn, i.designationId, i.continuationOfferId, i.coverageUntil] })),
  ] });
  return file!;
});

export const approveProviderFile = defineCommand('benefits.approveProviderFile', async (ctx, input: { fileId: Id }) => {
  const file = await fileForUpdate(ctx, input.fileId);
  ctx.expectVersion(file.version);
  if (file.state !== 'prepared') throw refuse('domain_rule_violated', 'provider_file_not_prepared');
  const approvedBy = actor(ctx);
  if (approvedBy === file.preparedBy) throw refuse('no_access', 'provider_approval_requires_second_actor');
  const instructions = await instructionsOf(ctx, file.id);
  const frozen = [];
  for (const { instruction, enrolment } of instructions) {
    await authorizeEnrolment(ctx, enrolment, instruction.designationId);
    if (enrolment.version !== instruction.enrolmentVersion) throw refuse('version_conflict', 'provider_instruction_changed');
    if (instruction.kind !== 'credit_order' || instruction.retryOf || !instruction.periodFrom || !instruction.periodTo) continue;
    const period = { from: instruction.periodFrom, to: instruction.periodTo };
    const [plan] = await plansOn(ctx, { planId: enrolment.planId, legalEntityId: file.legalEntityId, date: LocalDate.max(period.from, enrolment.from) });
    if (plan?.terms.providerId !== file.providerId) throw refuse('invalid_input', 'wrong_provider');
    const value = await estimate(ctx, enrolment, period);
    if (value?.state !== 'estimated') throw refuse('domain_rule_violated', 'credit_not_ready');
    const [snapshot] = await ctx.tx.insert(credit).values({ organizationId: ctx.organization.id, enrolmentId: enrolment.id,
      instructionId: instruction.id, periodFrom: period.from, periodTo: period.to, value }).onConflictDoNothing().returning();
    if (!snapshot) throw refuse('domain_rule_violated', 'credit_already_approved');
    await reportWrite(ctx, { stream: benefitCreditStream.name, subjectId: enrolment.relationshipId, from: period.from, to: LocalDate.addDays(period.to, 1),
      cause: { kind: 'benefits_credit_snapshot', id: snapshot.id } });
    frozen.push({ table: credit, id: snapshot.id, fields: [credit.value, credit.periodFrom, credit.periodTo] });
  }
  const [saved] = await ctx.tx.update(f).set({ state: 'approved', approvedBy, version: file.version + 1 }).where(fileMatch(ctx, file.id)).returning();
  await recordAuditEvent(ctx, { action: 'benefits.provider_file.approved', subject: auditSubject(file), changes: [{ table: f, id: file.id, fields: [f.state, f.approvedBy] }, ...frozen] });
  return saved!;
});

export const exportProviderFile = defineCommand('benefits.exportProviderFile', async (ctx, input: { fileId: Id }) => {
  const file = await fileForUpdate(ctx, input.fileId);
  ctx.expectVersion(file.version);
  if (file.state === 'prepared') throw refuse('domain_rule_violated', 'provider_file_not_approved');
  const lines = ['instruction_id,beneficiary_reference,operation,requested_on,option,period_from,period_to,credit_amount,currency,designation_reference,coverage_until'];
  for (const { instruction, enrolment } of await instructionsOf(ctx, file.id)) {
    await authorizeEnrolment(ctx, enrolment, instruction.designationId);
    // All cells are closed codes, UUIDs or dates; no free text or clinical data is exported.
    const [snapshot] = instruction.kind === 'credit_order'
      ? await ctx.tx.select({ value: credit.value }).from(credit).where(and(
          eq(credit.organizationId, ctx.organization.id), eq(credit.enrolmentId, enrolment.id), eq(credit.periodFrom, instruction.periodFrom!), eq(credit.periodTo, instruction.periodTo!),
        ))
      : [];
    if (instruction.kind === 'credit_order' && !snapshot) throw refuse('domain_rule_violated', 'credit_not_ready');
    const value = snapshot?.value.credit ?? snapshot?.value.employer;
    lines.push([instruction.id, instruction.enrolmentId, instruction.kind, instruction.requestedOn, instruction.option,
      instruction.periodFrom, instruction.periodTo, value?.amount, value?.currency, instruction.designationId, instruction.coverageUntil].join(','));
  }
  const version = file.state === 'approved' ? file.version + 1 : file.version;
  if (file.state === 'approved') await ctx.tx.update(f).set({ state: 'exported', version }).where(fileMatch(ctx, file.id));
  await recordAuditEvent(ctx, { action: 'benefits.provider_file.exported', subject: auditSubject(file), changes: [
    ...(file.state === 'approved' ? [{ table: f, id: file.id, fields: [f.state] }] : []),
  ] });
  return { filename: `benefits-${file.id}.csv`, csv: `${lines.join('\r\n')}\r\n`, version };
});

export const recordProviderDispatch = defineCommand('benefits.recordProviderDispatch', async (ctx, input: { fileId: Id; reference: string }) => {
  const file = await fileForUpdate(ctx, input.fileId);
  ctx.expectVersion(file.version);
  if (file.state !== 'exported') throw refuse('domain_rule_violated', 'provider_file_not_exported');
  const reference = input.reference.trim();
  if (!reference || reference.length > 160) throw refuse('invalid_input', 'invalid_provider_dispatch');
  for (const { enrolment, instruction } of await instructionsOf(ctx, file.id)) await authorizeEnrolment(ctx, enrolment, instruction.designationId);
  const [saved] = await ctx.tx.update(f).set({ state: 'dispatched', dispatchReference: reference, version: file.version + 1 })
    .where(fileMatch(ctx, file.id)).returning();
  await recordAuditEvent(ctx, { action: 'benefits.provider_file.dispatched', subject: auditSubject(file), changes: [
    { table: f, id: file.id, fields: [f.state, f.dispatchReference] },
  ] });
  return saved!;
});

export const retryProviderInstruction = defineCommand('benefits.retryProviderInstruction', async (ctx, input: { instructionId: Id; cutoff: LocalDate }) => {
  requirePermission(ctx, MANAGE);
  const cutoff = LocalDate.parse(input.cutoff);
  const [row] = await ctx.tx.select({ instruction: i, enrolment: e }).from(i).innerJoin(e, enrolmentJoin).where(instructionMatch(ctx, input.instructionId));
  if (!row) throw refuse('not_found', 'provider_instruction_not_found');
  const { instruction, enrolment } = row;
  await authorizeEnrolment(ctx, enrolment, instruction.designationId);
  const prior = await fileForUpdate(ctx, instruction.fileId);
  if (cutoff < prior.cutoff) throw refuse('invalid_input', 'invalid_provider_batch');
  if (enrolment.version !== instruction.enrolmentVersion) throw refuse('version_conflict', 'provider_instruction_changed');
  if (instruction.coverageUntil && instruction.coverageUntil < cutoff) throw refuse('domain_rule_violated', 'continuation_not_ready');
  const [plan] = await plansOn(ctx, { planId: enrolment.planId, legalEntityId: prior.legalEntityId,
    date: instruction.continuationOfferId ? LocalDate.addDays(instruction.requestedOn, -1) : cutoff });
  if (plan?.terms.providerId !== prior.providerId) throw refuse('invalid_input', 'wrong_provider');
  const [resent] = await ctx.tx.update(i).set({ state: 'resent' })
    .where(and(instructionMatch(ctx, instruction.id), eq(i.state, 'rejected'))).returning({ id: i.id });
  if (!resent) throw refuse('domain_rule_violated', 'provider_instruction_not_rejected');
  const [file] = await ctx.tx.insert(f).values({ organizationId: ctx.organization.id, providerId: prior.providerId, legalEntityId: prior.legalEntityId,
    cutoff, preparedBy: actor(ctx), state: 'prepared' }).returning();
  const [retry] = await ctx.tx.insert(i).values({ organizationId: ctx.organization.id, fileId: file!.id, enrolmentId: enrolment.id,
    enrolmentVersion: instruction.enrolmentVersion, kind: instruction.kind, requestedOn: instruction.requestedOn, option: instruction.option,
    retryOf: instruction.id, designationId: instruction.designationId, continuationOfferId: instruction.continuationOfferId, coverageUntil: instruction.coverageUntil,
    periodFrom: instruction.periodFrom, periodTo: instruction.periodTo, state: 'in_file' }).returning();
  await recordAuditEvent(ctx, { action: 'benefits.provider_instruction.retried', subject: auditSubject(file!), changes: [
    { table: f, id: file!.id, fields: [f.state, f.cutoff] }, { table: i, id: instruction.id, fields: [i.state] },
    { table: i, id: retry!.id, fields: [i.retryOf, i.kind, i.state, i.requestedOn] },
  ] });
  return file!;
});

export const recordProviderResponse = defineCommand('benefits.recordProviderResponse', async (ctx, input: {
  instructionId: Id; outcome: 'acknowledged' | 'rejected'; confirmedOn?: LocalDate; reference: string;
}) => {
  requirePermission(ctx, MANAGE);
  const reference = input.reference.trim();
  if (!reference || reference.length > 160 || !['acknowledged', 'rejected'].includes(input.outcome)
    || ((input.outcome === 'acknowledged') !== Boolean(input.confirmedOn))) throw refuse('invalid_input', 'invalid_provider_response');
  const [row] = await ctx.tx.select({ instruction: i, enrolment: e }).from(i).innerJoin(e, enrolmentJoin).where(instructionMatch(ctx, input.instructionId));
  if (!row) throw refuse('not_found', 'provider_instruction_not_found');
  await authorizeEnrolment(ctx, row.enrolment, row.instruction.designationId);
  const file = await fileForUpdate(ctx, row.instruction.fileId);
  if (file.state !== 'dispatched') throw refuse('domain_rule_violated', 'provider_file_not_dispatched');
  const [saved] = await ctx.tx.update(i).set({ state: input.outcome, responseReference: reference, confirmedOn: input.confirmedOn ? LocalDate.parse(input.confirmedOn) : null })
    .where(and(instructionMatch(ctx, row.instruction.id), eq(i.state, 'in_file'))).returning();
  if (!saved) throw refuse('domain_rule_violated', 'instruction_already_answered');
  const [pending] = await ctx.tx.select({ id: i.id }).from(i).where(and(eq(i.organizationId, ctx.organization.id), eq(i.fileId, file.id), eq(i.state, 'in_file'))).limit(1);
  if (!pending) await ctx.tx.update(f).set({ state: 'closed', version: file.version + 1 }).where(fileMatch(ctx, file.id));
  await recordAuditEvent(ctx, { action: 'benefits.provider_instruction.answered', subject: auditSubject(file), changes: [
    { table: i, id: saved.id, fields: [i.state, i.confirmedOn, i.responseReference] }, ...(!pending ? [{ table: f, id: file.id, fields: [f.state] }] : []),
  ] });
  return { ...saved, fileState: pending ? 'dispatched' : 'closed' };
});

/** The provider's dated coverage and its last requested change are independent of participation. */
export const providerCoverage = defineQuery('benefits.providerCoverage', async (ctx, input: { enrolmentId: Id; date: LocalDate; self?: boolean }) => {
  const date = LocalDate.parse(input.date);
  const rows = await readWithAccess(ctx, { capability: input.self ? SELF : VIEW, selfOnly: input.self ?? false,
    subjectKind: providerFileKind, tables: [i, e], subject: { person: e.personId, relationship: e.relationshipId, legalEntity: e.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ id: i.id, kind: i.kind, state: i.state, requestedOn: i.requestedOn, confirmedOn: i.confirmedOn, option: i.option, ...select })
      .from(i).innerJoin(e, enrolmentJoin).where(and(eq(i.organizationId, ctx.organization.id), eq(i.enrolmentId, input.enrolmentId),
        isNull(i.periodFrom), isNull(i.designationId), isNull(i.continuationOfferId), lte(i.requestedOn, date), where))
      .orderBy(desc(i.enrolmentVersion), desc(i.createdAt), desc(i.id)) });
  const latest = rows[0];
  if (!latest?.state) return null;
  const confirmed = rows.find(row => row.state === 'acknowledged' && row.confirmedOn && row.confirmedOn <= date);
  return { request: latest.state === 'rejected' ? 'rejected' : latest === confirmed ? 'confirmed' : 'pending',
    coverage: confirmed ? (confirmed.kind === 'exclusion' ? 'ended' : 'confirmed') : 'unconfirmed',
    confirmedOn: confirmed?.confirmedOn ?? null, option: confirmed?.kind === 'exclusion' ? null : confirmed?.option ?? null };
});

export const providerWorklist = defineQuery('benefits.providerWorklist', async (ctx, input: { providerId: Id; after?: Id }) =>
  readWithAccess(ctx, { capability: VIEW, subjectKind: providerFileKind, tables: [i, e],
    subject: { person: e.personId, relationship: e.relationshipId, legalEntity: e.legalEntityId },
    fields: { fileState: ['payroll_financial'], enrolmentId: ['payroll_financial'] },
    query: ({ where, select }) => ctx.tx.select({ id: i.id, fileId: i.fileId, enrolmentId: i.enrolmentId, fileState: f.state, kind: i.kind,
      requestedOn: i.requestedOn, confirmedOn: i.confirmedOn, coverageUntil: i.coverageUntil, state: i.state, cutoff: f.cutoff, ...select }).from(i)
      .innerJoin(e, enrolmentJoin).innerJoin(f, and(eq(f.organizationId, i.organizationId), eq(f.id, i.fileId)))
      .where(and(eq(i.organizationId, ctx.organization.id), eq(f.providerId, input.providerId), input.after ? gt(i.id, input.after) : undefined, where)).orderBy(i.id).limit(100) }));
