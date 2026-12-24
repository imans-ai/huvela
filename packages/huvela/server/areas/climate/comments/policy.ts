import { and, eq } from 'drizzle-orm';
import { accessContext, linkedUsersOf, profileHolders, scopesOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, defineSubjectKind, subjectKinds } from '../../../kernel/ids';
import { UNKNOWN, people } from '../../../kernel/people-port';
import { CLIMATE_MANAGE, climateToday, refuse, requirePermission } from '../surveys/kinds';
import { cohortOf } from '../results/lens';
import { openedOn } from '../results/release';
import { roundKind } from '../rounds/kinds';
import { type RoundRow, findRound } from '../rounds/rounds';
import { climateCommentReviewers, climateCommentSettings } from './schema';

export const COMMENT_REVIEW = 'huvela.climate_comments.review';
export const COMMENT_REVIEWER_PROFILE = 'climate.comment_reviewer';
const CONFIGURE = 'huvela.climate.configure';
const settingsKind = defineSubjectKind('climate_comment_settings');

export function registerCommentSettings(): void {
  subjectKinds.register(settingsKind, 'climate');
}

export const denied = () => new HuvelaError('no_access', { message: 'Climate comments are outside the viewer’s access' });

async function settingsOf(ctx: OperationContext) {
  const [row] = await ctx.tx.select().from(climateCommentSettings).where(eq(climateCommentSettings.organizationId, ctx.organization.id));
  return row;
}

async function rosterOf(ctx: OperationContext, roundId: Id) {
  const [row] = await ctx.tx.select().from(climateCommentReviewers).where(and(eq(climateCommentReviewers.organizationId, ctx.organization.id), eq(climateCommentReviewers.roundId, roundId)));
  return row;
}

/** Carry nominations, never permissions: review still re-checks the live Grant and separation. */
export async function carrySuggestionReviewers(ctx: CommandContext, from: Id, to: Id): Promise<void> {
  const roster = await rosterOf(ctx, from);
  if (!roster) return;
  const [row] = await ctx.tx.insert(climateCommentReviewers).values({ organizationId: ctx.organization.id, roundId: to, personIds: roster.personIds, version: 1 }).returning();
  await recordAuditEvent(ctx, { action: 'climate.comment_reviewers.changed', subject: { kind: roundKind, id: to },
    changes: [{ table: climateCommentReviewers, id: row!.id, fields: [climateCommentReviewers.personIds] }] });
}

async function separated(ctx: OperationContext, round: RoundRow, personId: Id, userId: string, cohort: Awaited<ReturnType<typeof cohortOf>>): Promise<boolean> {
  if ((await settingsOf(ctx))?.strict === false) return true;
  if (userId === round.scheduledBy || userId === round.openedBy || personId === round.openedByPersonId) return false;
  if (round.state === 'scheduled') return true;
  // Pre-migration Rounds do not have a reliable opener. Do not assume the scheduler was the opener.
  if (round.openedBy === null || !cohort.length || cohort.length !== round.inScope || cohort.some(facts => facts.unitLine === UNKNOWN)) return false;
  const units = new Set(cohort.flatMap(facts => facts.unitLine === UNKNOWN ? [] : facts.unitLine.slice(0, -1)));
  for (const on of new Set([openedOn(round), climateToday(ctx)])) {
    const relationships = await people(ctx).relationshipsOf(ctx, { personId, on });
    if (!relationships.length) continue;
    const own = new Set(relationships.map(item => item.relationshipId));
    for (const unitId of units) {
      const head = await people(ctx).unitHead(ctx, { unitId, on });
      if (head && own.has(head)) return false;
    }
    // Unlike the substantive head lookup, the management port resolves acting cover.
    for (const member of cohort) {
      if (member.unitLine === UNKNOWN || member.unitLine.length < 2) continue;
      const manager = await people(ctx).managerOf(ctx, { relationshipId: member.relationshipId, on });
      if (manager.source === 'acting' && manager.relationshipId && own.has(manager.relationshipId)) return false;
    }
  }
  return true;
}

/** Permission + live matching Grant + named Person + separation, on every moderation operation. */
export async function reviewerOf(ctx: OperationContext, round: RoundRow) {
  const viewer = await accessContext(ctx);
  if (ctx.actor.kind !== 'user' || !viewer.personId || !(await rosterOf(ctx, round.id))?.personIds.includes(viewer.personId)) throw denied();
  const userId = ctx.actor.userId;
  const grants = (await scopesOf(ctx, { capability: COMMENT_REVIEW })).scopes;
  if (!grants.some(grant => !round.suggestionMonth || (grant.legalEntityIds === null && grant.unitIds === null))) throw denied();
  const cohort = await cohortOf(ctx, round);
  const holders = await profileHolders(ctx, { profile: COMMENT_REVIEWER_PROFILE, subjects: cohort, dataClass: 'employment' });
  if (!cohort.length || cohort.length !== round.inScope
    || !holders.some(holder => holder.userId === userId && holder.personId === viewer.personId)
    || !(await separated(ctx, round, viewer.personId, userId, cohort))) throw denied();
  return cohort;
}

export const commentReviewers = defineQuery('climate.commentReviewers', async (ctx, input: { roundId: Id }) => {
  requirePermission(ctx, CLIMATE_MANAGE);
  const round = await findRound(ctx, input.roundId);
  const row = await rosterOf(ctx, round.id);
  return { personIds: row?.personIds ?? [], version: row?.version ?? 0 };
});

export const setCommentReviewers = defineCommand('climate.setCommentReviewers', async (ctx, input: { roundId: Id; personIds: readonly Id[] }) => {
  requirePermission(ctx, CLIMATE_MANAGE);
  if (input.personIds.length < 1 || input.personIds.length > 3 || new Set(input.personIds).size !== input.personIds.length) {
    throw refuse('invalid_input', 'comment_reviewer_count', ['personIds']);
  }
  const round = await findRound(ctx, input.roundId, { lock: true });
  if (round.identityMode !== 'anonymous' || round.state === 'cancelled') throw refuse('domain_rule_violated', 'comment_anonymous_only');
  const old = await rosterOf(ctx, round.id);
  ctx.expectVersion(old?.version ?? 0);
  const cohort = await cohortOf(ctx, round);
  const users = await linkedUsersOf(ctx, input.personIds);
  const holders = round.state === 'scheduled' ? null : await profileHolders(ctx, { profile: COMMENT_REVIEWER_PROFILE, subjects: cohort, dataClass: 'employment' });
  for (const personId of input.personIds) {
    const user = users.get(personId);
    if (!user || (holders && !holders.some(holder => holder.userId === user && holder.personId === personId))) throw refuse('domain_rule_violated', 'comment_reviewer_grant');
    if (!(await separated(ctx, round, personId, user, cohort))) throw refuse('domain_rule_violated', 'comment_separation');
  }
  const values = { personIds: [...input.personIds], version: (old?.version ?? 0) + 1 };
  const [row] = old
    ? await ctx.tx.update(climateCommentReviewers).set(values).where(eq(climateCommentReviewers.id, old.id)).returning()
    : await ctx.tx.insert(climateCommentReviewers).values({ organizationId: ctx.organization.id, roundId: round.id, ...values }).returning();
  await recordAuditEvent(ctx, {
    action: 'climate.comment_reviewers.changed', subject: { kind: roundKind, id: round.id },
    changes: [{ table: climateCommentReviewers, id: row!.id, fields: [climateCommentReviewers.personIds] }],
  });
  return values;
});

export const setCommentSeparation = defineCommand('climate.setCommentSeparation', async (ctx, input: { strict: boolean }) => {
  requirePermission(ctx, CONFIGURE);
  const old = await settingsOf(ctx);
  ctx.expectVersion(old?.version ?? 0);
  const values = { strict: input.strict, version: (old?.version ?? 0) + 1 };
  const [row] = old
    ? await ctx.tx.update(climateCommentSettings).set(values).where(and(eq(climateCommentSettings.id, old.id), eq(climateCommentSettings.version, old.version))).returning()
    : await ctx.tx.insert(climateCommentSettings).values({ organizationId: ctx.organization.id, ...values }).onConflictDoNothing().returning();
  if (!row) throw new HuvelaError('version_conflict');
  await recordAuditEvent(ctx, {
    action: 'climate.comment_separation.changed', subject: { kind: settingsKind, id: row.id },
    changes: [{ table: climateCommentSettings, id: row.id, fields: [{ column: climateCommentSettings.strict, from: old?.strict ?? true, to: row.strict }] }],
  });
  return values;
});

export const commentSeparation = defineQuery('climate.commentSeparation', async (ctx, _input: Record<string, never>) => {
  requirePermission(ctx, CONFIGURE);
  const row = await settingsOf(ctx);
  return { strict: row?.strict ?? true, version: row?.version ?? 0 };
});
