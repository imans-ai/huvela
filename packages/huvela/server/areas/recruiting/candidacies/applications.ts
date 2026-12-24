import { and, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { type AnswerValue, admitRespondent, submitAnswers } from '../../../kernel/questionnaire';
import { actorId, groupErrors } from '../configuration/errors';
import { recruitingCloseReason } from '../configuration/schema';
import { findOpening } from '../openings/openings';
import { internalPublications } from '../openings/postings';
import { managedCandidacy } from './access';
import { writeCandidacy, writeClose } from './candidacies';
import { candidacyKind } from './kinds';
import { recruitingCandidacy, recruitingRequirementFlag } from './schema';

const { refuse, notFound } = groupErrors('candidacies');

/** Applies to exactly the version shown to the signed-in employee, rechecking eligibility under the Opening lock. */
export const applyInternally = defineCommand('recruiting.applyInternally', async (ctx, input: { postingVersionId: Id; answers: Readonly<Record<string, AnswerValue>> }) => {
  const [visible] = await internalPublications(ctx, input.postingVersionId);
  if (!visible) throw notFound('posting');
  await findOpening(ctx, visible.opening.id, { lock: true });
  const [application] = await internalPublications(ctx, input.postingVersionId);
  if (!application) throw notFound('posting');
  if (application.eligibility.status !== 'eligible') throw refuse('domain_rule_violated', 'internal_not_eligible');
  const { version, personId, opening } = application;
  const submissionId = newId();
  let admissionId: Id | null = null;
  if (version.collectionId) {
    admissionId = (await admitRespondent(ctx, { collectionId: version.collectionId, respondent: { personId } })).id;
    await submitAnswers(ctx, { admissionId, answers: input.answers });
  }
  else if (Object.keys(input.answers).length > 0) {
    throw refuse('invalid_input', 'application_has_no_form');
  }
  const candidacy = await writeCandidacy(ctx, { openingId: opening.id, origin: 'internal' }, {
    application: { personId, postingVersionId: version.id, admissionId, submissionId },
  });
  const unmet = version.rules.flatMap((rule) => {
    const answer = input.answers[rule.item];
    return typeof answer === 'string' && !rule.accepted.includes(answer)
      ? [{ organizationId: ctx.organization.id, candidacyId: candidacy.id, submissionId, rule, answer }]
      : [];
  });
  const flags = unmet.length ? await ctx.tx.insert(recruitingRequirementFlag).values(unmet).returning() : [];
  await recordAuditEvent(ctx, {
    action: 'recruiting.candidacy.applied_internally',
    subject: { kind: candidacyKind, id: candidacy.id, personId, legalEntityId: opening.legalEntityId },
    changes: flags.map(flag => ({ table: recruitingRequirementFlag, id: flag.id, fields: [recruitingRequirementFlag.state, recruitingRequirementFlag.answer] })),
  });
  return { id: candidacy.id, state: candidacy.state, version: candidacy.version, flags: flags.map(({ id, state, rule }) => ({ id, state, item: rule.item })) };
});

/** A recruiter decides all selected open flags for this Candidacy; confirmation uses the ordinary audited close transition. */
export const decideRequirementFlags = defineCommand('recruiting.decideRequirementFlags', async (ctx, input: { candidacyId: Id; flagIds: readonly Id[]; decision: 'confirmed' | 'overridden' }) => {
  const row = await managedCandidacy(ctx, input.candidacyId);
  if (row.state !== 'active' || input.flagIds.length === 0 || input.flagIds.length > 40 || !['confirmed', 'overridden'].includes(input.decision)) {
    throw refuse('domain_rule_violated', 'requirement_flags_invalid');
  }
  const matching = and(eq(recruitingRequirementFlag.organizationId, ctx.organization.id), eq(recruitingRequirementFlag.candidacyId, row.id),
    eq(recruitingRequirementFlag.state, 'open'), inArray(recruitingRequirementFlag.id, [...input.flagIds]));
  const flags = await ctx.tx.update(recruitingRequirementFlag).set({ state: input.decision, decidedBy: actorId(ctx), decidedAt: ctx.clock.now() }).where(matching).returning();
  if (flags.length !== new Set(input.flagIds).size) throw notFound('requirement_flag');
  if (input.decision === 'confirmed') {
    const [reason] = await ctx.tx.select().from(recruitingCloseReason).where(and(
      eq(recruitingCloseReason.organizationId, ctx.organization.id), eq(recruitingCloseReason.code, 'requirements_not_met'), eq(recruitingCloseReason.active, true),
    ));
    if (!reason) throw refuse('domain_rule_violated', 'requirement_reason_unavailable');
    await writeClose(ctx, row, { reasonId: reason.id }, 'rejected');
  }
  else {
    await ctx.tx.update(recruitingCandidacy).set({ version: row.version + 1 }).where(and(eq(recruitingCandidacy.organizationId, ctx.organization.id), eq(recruitingCandidacy.id, row.id)));
  }
  await recordAuditEvent(ctx, {
    action: 'recruiting.requirement_flags.decided',
    subject: { kind: candidacyKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId },
    changes: flags.map(flag => ({ table: recruitingRequirementFlag, id: flag.id, fields: [recruitingRequirementFlag.state] })),
  });
  return { id: row.id, version: row.version + 1, count: flags.length };
});
