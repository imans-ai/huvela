import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { structuralGrantHolders } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { activeSubject, actor, covering, denied, lens, manageCode, mayPropose, missing, refused, scope } from '../access';
import { checkCatalog, readiness } from '../catalogs';
import { id, nominationInput, postInput } from '../model';
import { requirePlan, samePost } from '../plans/plans';
import { acceptProposal, submit } from '../plans/proposals';
import { nominationClock, retain } from '../retention';
import { attachOutcome } from '../reviews/reviews';
import { nominationKind } from './bench';
import { successionNomination as n } from './schema';

export const nominate = defineCommand('succession.nominate', async (ctx, raw: z.input<typeof nominationInput>) => {
  const { proposalId, reviewBy, ...input } = nominationInput.parse(raw);
  const access = await lens(ctx, 'manage');
  const { row: plan, post } = await requirePlan(ctx, access, input.planId, true);
  if (plan.state !== 'active') throw refused('inactive_plan');
  const subject = await activeSubject(ctx, input.relationshipId, access.today);
  if (post.incumbents.some(row => row.personId === subject.personId)) throw refused('incumbent_cannot_be_successor');
  const owners = await Promise.all(input.actions.flatMap(action => action.kind === 'text' ? [activeSubject(ctx, action.ownerRelationshipId, access.today)] : []));
  if (!(await covering(ctx, access, [], [subject, ...owners], post.grants)).length) throw denied();
  await checkCatalog(ctx, readiness.key, [input.readiness], access.today);
  if (reviewBy && reviewBy < access.today) throw refused('review_in_past');
  ctx.expectVersion(0);
  if (input.reviewId) await attachOutcome(ctx, access, input.reviewId, subject, post.grants);
  const proposal = proposalId
    ? await acceptProposal(ctx, proposalId, item => item.kind === 'successor'
      && samePost(item.input.post, plan.post) && item.input.relationshipId === subject.relationshipId)
    : null;
  const [row] = await ctx.tx.insert(n).values({ ...input, reviewBy: reviewBy ?? LocalDate.addMonths(access.today, 12),
    personId: subject.personId, proposedBy: actor(ctx), organizationId: ctx.organization.id, state: 'proposed' }).onConflictDoNothing().returning();
  if (!row) throw refused('already_nominated');
  await recordAuditEvent(ctx, { action: 'succession.nomination.proposed', subject: { kind: nominationKind, id: row.id, personId: row.personId },
    changes: [{ table: n, id: row.id, fields: [n.readiness, n.justification, n.state] }], ...(proposal ? { reason: 'Manager proposal accepted for consideration' } : {}) });
  return { id: row.id, version: row.version };
});

export const successorInput = nominationInput.omit({ planId: true, proposalId: true, reviewId: true, actions: true }).extend({ post: postInput });
export const proposeSuccessor = defineCommand('succession.proposeSuccessor', async (ctx, raw: z.input<typeof successorInput>) => {
  const input = successorInput.parse(raw);
  const proposer = await mayPropose(ctx, input);
  const { today } = await lens(ctx, 'read');
  await checkCatalog(ctx, readiness.key, [input.readiness], today);
  return submit(ctx, proposer, { kind: 'successor', input: { ...input, actions: [] } });
});

async function decide(ctx: CommandContext, raw: { nominationId: Id; soleAuthority?: boolean }, state: 'confirmed' | 'withdrawn') {
  const access = await lens(ctx, 'manage');
  if (!access.eligible.length) throw denied();
  const nominationId = id.parse(raw.nominationId);
  const where = and(scope(ctx, n), eq(n.id, nominationId));
  const [ref] = await ctx.tx.select({ planId: n.planId }).from(n).where(where);
  if (!ref) throw missing();
  const { row: plan, post } = await requirePlan(ctx, access, ref.planId, true);
  const [row] = await ctx.tx.select().from(n).where(where).for('update');
  if (!row) throw missing();
  const subject = await activeSubject(ctx, row.relationshipId, access.today);
  if (!(await covering(ctx, access, [], [subject], post.grants)).length) throw missing();
  ctx.expectVersion(row.version);
  let soleAuthority = false;
  if (state === 'confirmed') {
    if (plan.state !== 'active' || row.state !== 'proposed') throw refused('nomination_not_pending');
    if (row.proposedBy === actor(ctx)) {
      if (!raw.soleAuthority || ctx.actor.kind !== 'user') throw refused('second_planner_required');
      const holders = await structuralGrantHolders(ctx, [manageCode, 'huvela.talent.manage'], { standingClass: 'talent' });
      const planners = [...holders].filter(([, scopes]) => scopes.get(manageCode)?.some(grant =>
        scopes.get('huvela.talent.manage')?.some(other => grant.grantId === other.grantId)));
      if (planners.length !== 1 || planners[0]?.[0] !== ctx.actor.userId) throw refused('second_planner_required');
      soleAuthority = true;
    }
    if (row.reviewBy < access.today || post.incumbents.some(item => item.personId === row.personId)) throw refused('nomination_outdated');
    await checkCatalog(ctx, readiness.key, [row.readiness], access.today);
  }
  else if (row.state !== 'proposed' && row.state !== 'confirmed') throw refused('nomination_not_open');
  const version = row.version + 1;
  await ctx.tx.update(n).set({ state, version, ...(state === 'confirmed' ? { confirmedBy: actor(ctx) } : {}) }).where(where);
  if (state === 'withdrawn') await retain(ctx, nominationClock, row.id, [row.personId], { closedOn: access.today, legalEntityId: subject.legalEntityId });
  await recordAuditEvent(ctx, { action: `succession.nomination.${state}`, subject: { kind: nominationKind, id: row.id, personId: row.personId },
    changes: [{ table: n, id: row.id, fields: [n.state, n.confirmedBy] }], ...(soleAuthority ? { reason: 'Sole authority' } : {}) });
  return { id: row.id, version };
}

export const confirmNomination = defineCommand('succession.confirmNomination', (ctx, input: { nominationId: Id; soleAuthority?: boolean }) => decide(ctx, input, 'confirmed'));
export const withdrawNomination = defineCommand('succession.withdrawNomination', (ctx, input: { nominationId: Id }) => decide(ctx, input, 'withdrawn'));
