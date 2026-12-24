import { and, desc, eq, inArray } from 'drizzle-orm';
import { defineCommand, defineQuery, type CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { people } from '../../../kernel/people-port';
import { writeAssignment } from './assignments';
import { proposeGroups, type Placement } from './domain/exposure';
import { type Decision, type Proposal, type Trigger, VIEW } from './model';
import { safetyMappingRule, safetyReview } from './schema';
import { activeAssignments, actor, anchorsOf, audit, groupOf, hazardKeys, manage, permission, publishedOn, readReviews, required, rule, tenant, versionOf, type Anchors } from './store';

export async function openExposureReview(ctx: CommandContext, input: Anchors & { trigger: Trigger; triggerId: Id; date: LocalDate; corrects?: Id | null }) {
  const t = safetyReview;
  const existing = await ctx.tx.select({ id: t.id }).from(t).where(and(tenant(ctx, t), eq(t.relationshipId, input.relationshipId), eq(t.trigger, input.trigger), eq(t.triggerId, input.triggerId))).limit(1);
  if (existing.length) return;
  if (input.corrects) await retireExposureReview(ctx, { ...input, triggerId: input.corrects, state: 'superseded' });
  const row = await anchorsOf(ctx, input.relationshipId, input.date);
  const work = row.groups.work_setting;
  const assignment = row.groups.assignment;
  const placed = assignment?.state === 'known' ? assignment.value as Placement<Id> & { functionJobId?: Id | null } : {};
  const placement: Placement<Id> = {
    ...placed,
    functionId: placed.functionJobId ?? null,
    ...(work?.state === 'known' ? work.value as Placement<Id> : {}),
  };
  const mappings = safetyMappingRule;
  const versions = placement.establishmentId ? await ctx.tx.selectDistinctOn([mappings.ruleId]).from(mappings).where(tenant(ctx, mappings)).orderBy(mappings.ruleId, desc(mappings.version)) : [];
  const proposals: Proposal[] = [];
  for (const proposed of proposeGroups(placement, versions.filter(version => version.enabled).map(version => ({ ...version, id: version.ruleId })))) {
    const groupVersionId = await publishedOn(ctx, proposed.groupId, input.date);
    if (groupVersionId) proposals.push({ ...proposed, groupVersionId });
  }
  const current = await activeAssignments(ctx, input.date, { relationshipId: input.relationshipId });
  const before = hazardKeys(current.flatMap(({ group }) => group.hazards));
  const after = hazardKeys((await Promise.all(proposals.map(({ groupVersionId }) => versionOf(ctx, groupVersionId)))).flatMap(version => version.hazards));
  const auto = proposals.length === 1 && versions.filter(version => version.enabled && proposeGroups(placement, [{ ...version, id: version.ruleId }]).length).length === 1
    && current.length === 1 && current[0]?.group.id === proposals[0]?.groupVersionId;
  const [review] = await ctx.tx.insert(t).values({
    organizationId: ctx.organization.id, relationshipId: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId,
    trigger: input.trigger, triggerId: input.triggerId, effectiveOn: input.date, dueOn: input.date,
    state: auto ? 'confirmed' : proposals.length ? 'proposed' : 'open', current: current.map(({ slot }) => slot.groupId), proposals,
    hazardDifference: { added: after.filter(code => !before.includes(code)), removed: before.filter(code => !after.includes(code)) },
    decisions: auto && proposals[0] ? [{ action: 'no_change', groupId: proposals[0].groupId, groupVersionId: proposals[0].groupVersionId }] : null,
    decidedBy: auto ? actor(ctx) : null,
  }).onConflictDoNothing().returning({ id: t.id });
  if (review) await audit(ctx, auto ? 'exposure_review.confirmed' : 'exposure_review.opened', review.id, row);
}

export async function retireExposureReview(ctx: CommandContext, input: Anchors & { triggerId: Id; state: 'superseded' | 'cancelled' }) {
  const t = safetyReview;
  const rows = await ctx.tx.select().from(t).where(and(tenant(ctx, t), eq(t.relationshipId, input.relationshipId), eq(t.triggerId, input.triggerId), inArray(t.state, ['open', 'proposed', 'confirmed']))).for('update');
  for (const row of rows) {
    const assignments = await activeAssignments(ctx, row.effectiveOn, { relationshipId: row.relationshipId });
    for (const { slot, fact } of assignments) if (fact.reviewId === row.id && fact.validFrom === row.effectiveOn) {
      await groupOf(ctx, slot.groupId, true);
      await writeAssignment(ctx, slot, { groupId: slot.groupId, groupVersionId: null, date: row.effectiveOn });
    }
    await ctx.tx.update(t).set({ state: input.state, version: row.version + 1 }).where(and(tenant(ctx, t), eq(t.id, row.id)));
    await audit(ctx, `exposure_review.${input.state}`, row.id, row);
  }
}

export const confirmReview = defineCommand('safety.confirmReview', async (ctx, input: { reviewId: Id; decisions: Decision[] }) => {
  const t = safetyReview;
  const where = and(tenant(ctx, t), eq(t.id, input.reviewId));
  const review = required((await ctx.tx.select().from(t).where(where).for('update'))[0], 'exposure_review');
  await manage(ctx, review);
  ctx.expectVersion(review.version);
  if (review.state !== 'open' && review.state !== 'proposed') rule('review_not_open');
  if (new Set(input.decisions.map(({ groupId }) => groupId)).size !== input.decisions.length) rule('duplicate_decision', 'invalid_input');
  for (const decision of [...input.decisions].sort((a, b) => a.groupId.localeCompare(b.groupId))) {
    const group = await groupOf(ctx, decision.groupId, true);
    const proposal = review.proposals.find(item => item.groupId === group.id);
    if (decision.action === 'no_change') {
      if (!review.current.includes(group.id)) rule('no_current_assignment');
      continue;
    }
    const groupVersionId = decision.action === 'end' ? null : await publishedOn(ctx, group.id, review.effectiveOn);
    if (decision.action !== 'end' && (!groupVersionId || (decision.groupVersionId ?? proposal?.groupVersionId ?? groupVersionId) !== groupVersionId)) rule('review_proposal_stale', 'version_conflict');
    await writeAssignment(ctx, review, { ...decision, groupVersionId, date: review.effectiveOn, reviewId: review.id, ...(proposal ? { ruleId: proposal.ruleId, ruleVersion: proposal.ruleVersion } : {}) });
  }
  await ctx.tx.update(t).set({ state: 'confirmed', decisions: input.decisions, decidedBy: actor(ctx), version: review.version + 1 }).where(where);
  await audit(ctx, 'exposure_review.confirmed', review.id, review);
  return { id: review.id, version: review.version + 1 };
});

export const exposureReviews = defineQuery('safety.exposureReviews', async (ctx, input: { relationshipId?: Id }) => {
  permission(ctx, VIEW);
  const rows = (await readReviews(ctx, VIEW, input.relationshipId)).filter(row => row.state !== undefined);
  const names = await people(ctx).displayNames(ctx, { personIds: rows.flatMap(row => row.directoryPersonId ? [row.directoryPersonId] : []), purpose: 'everyday' });
  return rows.map(({ directoryPersonId, ...row }) => ({ ...row, personName: directoryPersonId ? names.get(directoryPersonId) ?? null : null }));
});
