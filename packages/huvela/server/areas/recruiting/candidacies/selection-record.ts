import { and, asc, desc, eq, getTableColumns } from 'drizzle-orm';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { Instant } from '../../../kernel/time';
import { actorId, groupErrors } from '../configuration/errors';
import { RECRUITING_MANAGE, RECRUITING_VIEW } from '../configuration/kinds';
import { recruitingDecision } from '../evaluation/schema';
import { findOpening } from '../openings/openings';
import { type CandidacyRow, managedCandidacy, reachedCandidacy } from './access';
import { writeReopen } from './candidacies';
import { candidacyKind } from './kinds';
import { ACCOMMODATION_OPTIONS, recruitingCandidacy, recruitingCandidacySubmission, recruitingCandidacyTransition, recruitingCandidateRecord, recruitingRequirementFlag } from './schema';

const { refuse, notFound } = groupErrors('candidacies');
type RecordInput = Pick<typeof recruitingCandidateRecord.$inferInsert, 'kind' | 'details' | 'protectedDetails'>;

function required(value: string, field: string, max = 1000): string {
  const result = value.trim();
  if (!result || result.length > max) throw refuse('invalid_input', 'selection_text_invalid', [field]);
  return result;
}

async function append(ctx: CommandContext, row: CandidacyRow, input: RecordInput) {
  const [record] = await ctx.tx.insert(recruitingCandidateRecord).values({
    ...input, organizationId: ctx.organization.id, candidacyId: row.id, at: ctx.clock.now(), actor: actorId(ctx),
  }).returning({ id: recruitingCandidateRecord.id });
  await recordAuditEvent(ctx, {
    action: `recruiting.candidacy.${input.kind}_recorded`,
    subject: { kind: candidacyKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId },
    changes: [{ table: recruitingCandidateRecord, id: record!.id, fields: [recruitingCandidateRecord.kind, recruitingCandidateRecord.details, recruitingCandidateRecord.protectedDetails] }],
  });
  return { id: record!.id };
}

async function protectedWrite(ctx: CommandContext, id: Id) {
  const row = await managedCandidacy(ctx, id);
  await authorize(ctx, { capability: RECRUITING_MANAGE, subject: row, classes: ['protected'] });
  return row;
}

export const recordEligibilityDeclaration = defineCommand('recruiting.recordEligibilityDeclaration', async (ctx, input: { id: Id; targetGroup: string; declared: boolean; means: string }) => {
  const row = await protectedWrite(ctx, input.id);
  const opening = await findOpening(ctx, row.openingId);
  if (!opening.targetGroups.includes(input.targetGroup)) throw refuse('invalid_input', 'target_group_not_on_opening', ['targetGroup']);
  // ADR 0073: retain the candidate's statement, never the basis of Quota Eligibility.
  return append(ctx, row, { kind: 'declaration', protectedDetails: { targetGroup: input.targetGroup, declared: input.declared, means: required(input.means, 'means', 80) } });
});

export const recordAccommodation = defineCommand('recruiting.recordAccommodation', async (ctx, input: { id: Id; options: readonly (typeof ACCOMMODATION_OPTIONS)[number][] }) => {
  const row = await protectedWrite(ctx, input.id);
  if (input.options.some(option => !ACCOMMODATION_OPTIONS.includes(option))) throw refuse('invalid_input', 'accommodation_invalid', ['options']);
  return append(ctx, row, { kind: 'accommodation', protectedDetails: { options: [...new Set(input.options)] } });
});

export const recordCorrection = defineCommand('recruiting.recordCorrection', async (ctx, input: { id: Id; means: string; description: string; submissionId?: Id; flag?: { id: Id; answer: string } }) => {
  const row = await managedCandidacy(ctx, input.id);
  const of = ctx.organization.id;
  let submissionId = input.submissionId ?? null;
  if (input.flag) {
    const [flag] = await ctx.tx.select().from(recruitingRequirementFlag).where(and(eq(recruitingRequirementFlag.organizationId, of), eq(recruitingRequirementFlag.candidacyId, row.id), eq(recruitingRequirementFlag.id, input.flag.id)));
    if (!flag || (submissionId !== null && submissionId !== flag.submissionId)) throw notFound('requirement_flag');
    submissionId = flag.submissionId;
    const state = flag.rule.accepted.includes(input.flag.answer) ? 'cleared' : 'open';
    await ctx.tx.update(recruitingRequirementFlag).set({ state, decidedAt: null, decidedBy: null })
      .where(and(eq(recruitingRequirementFlag.organizationId, of), eq(recruitingRequirementFlag.id, flag.id)));
    await recordAuditEvent(ctx, {
      action: 'recruiting.requirement_flag.rechecked', subject: { kind: candidacyKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId },
      changes: [{ table: recruitingRequirementFlag, id: flag.id, fields: [{ column: recruitingRequirementFlag.state, from: flag.state, to: state }] }],
    });
  }
  if (submissionId !== null) {
    const [submission] = await ctx.tx.select({ id: recruitingCandidacySubmission.id }).from(recruitingCandidacySubmission)
      .where(and(eq(recruitingCandidacySubmission.organizationId, of), eq(recruitingCandidacySubmission.candidacyId, row.id), eq(recruitingCandidacySubmission.id, submissionId)));
    if (!submission) throw notFound('submission');
  }
  return append(ctx, row, { kind: 'correction', details: { means: required(input.means, 'means', 80), description: required(input.description, 'description'), submissionId, flagId: input.flag?.id ?? null, answer: input.flag ? required(input.flag.answer, 'answer', 150) : null } });
});

export const recordReconsideration = defineCommand('recruiting.recordReconsideration', async (ctx, input: { id: Id; requestedAt: Instant; means: string; grounds: string; outcome: 'upheld' | 'reopened'; rationale: string; requestId?: Id }) => {
  const row = await managedCandidacy(ctx, input.id);
  if (row.outcome !== 'rejected' || row.state !== 'closed') throw refuse('domain_rule_violated', 'reconsideration_requires_rejection');
  if (input.requestedAt > ctx.clock.now() || !['upheld', 'reopened'].includes(input.outcome)) throw refuse('invalid_input', 'reconsideration_invalid');
  const [closure] = await ctx.tx.select({ actor: recruitingCandidacyTransition.actor }).from(recruitingCandidacyTransition)
    .where(and(eq(recruitingCandidacyTransition.organizationId, ctx.organization.id), eq(recruitingCandidacyTransition.candidacyId, row.id), eq(recruitingCandidacyTransition.event, 'closed')))
    .orderBy(desc(recruitingCandidacyTransition.at), desc(recruitingCandidacyTransition.createdAt)).limit(1);
  const [decision] = await ctx.tx.select({ actor: recruitingDecision.recordedBy, personId: recruitingDecision.deciderPersonId }).from(recruitingDecision)
    .where(and(eq(recruitingDecision.organizationId, ctx.organization.id), eq(recruitingDecision.candidacyId, row.id), eq(recruitingDecision.outcome, 'reject')))
    .orderBy(desc(recruitingDecision.at), desc(recruitingDecision.serial)).limit(1);
  const actor = actorId(ctx);
  if (closure?.actor === actor || decision?.actor === actor || (decision && decision.personId === await linkedPersonOf(ctx))) throw refuse('no_access', 'original_decider');
  const rationale = required(input.rationale, 'rationale');
  if (input.outcome === 'reopened') await writeReopen(ctx, row, { reason: rationale });
  return append(ctx, row, { kind: 'reconsideration', details: { means: required(input.means, 'means', 80), requestedAt: input.requestedAt, grounds: required(input.grounds, 'grounds'), outcome: input.outcome, rationale, requestId: input.requestId ?? null } });
});

export const selectionRecord = defineQuery('recruiting.selectionRecord', async (ctx, input: { id: Id }) => {
  const reached = await reachedCandidacy(ctx, input.id);
  // A selection-rights trail is for recruiters, never a hiring manager or interviewer projection.
  if (!reached.granted || reached.role !== 'recruiter') throw notFound('candidacy');
  const rows = await readWithAccess(ctx, {
    capability: RECRUITING_VIEW, subjectKind: candidacyKind,
    subject: { person: recruitingCandidacy.personId, legalEntity: recruitingCandidacy.legalEntityId, unit: recruitingCandidacy.unitId },
    tables: recruitingCandidateRecord,
    query: async ({ where, select }) => ctx.tx.select({ ...getTableColumns(recruitingCandidateRecord), ...select }).from(recruitingCandidateRecord)
      .innerJoin(recruitingCandidacy, and(eq(recruitingCandidacy.organizationId, recruitingCandidateRecord.organizationId), eq(recruitingCandidacy.id, recruitingCandidateRecord.candidacyId)))
      .where(and(where, eq(recruitingCandidateRecord.organizationId, ctx.organization.id), eq(recruitingCandidateRecord.candidacyId, input.id)))
      .orderBy(asc(recruitingCandidateRecord.at), asc(recruitingCandidateRecord.createdAt)),
  });
  return rows.filter(row => row.details != null || row.protectedDetails != null).map(({ id, at, kind, details, protectedDetails }) => ({ id, at, kind, details, protectedDetails }));
});
