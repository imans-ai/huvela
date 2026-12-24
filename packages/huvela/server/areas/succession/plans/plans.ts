import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { scopesOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { type Lens, actor, covering, denied, exportCode, lens, log, mayPropose, missing, postCover, refused, scope } from '../access';
import { checkCatalog, criticality } from '../catalogs';
import { id, note, planInput } from '../model';
import { bench } from '../nominations/bench';
import { successionNomination } from '../nominations/schema';
import { beforeDisposal, nominationClock, planClock, planKind, retain } from '../retention';
import { acceptProposal, submit } from './proposals';
import { scheduleSuccessionReminder } from './reminders';
import { successionPlan as p } from './schema';

export { planKind } from '../retention';

export const declarePlan = defineCommand('succession.declarePlan', async (ctx, raw: z.input<typeof planInput>) => {
  const { proposalId, reviewBy, ...input } = planInput.parse(raw);
  const access = await lens(ctx, 'manage');
  if (!access.eligible.length) throw denied();
  const post = await postCover(ctx, access, input.post);
  if (!post.grants.length) throw denied();
  await checkCatalog(ctx, criticality.key, input.criteria, access.today);
  if (reviewBy && reviewBy < access.today) throw refused('review_in_past');
  ctx.expectVersion(0);
  if (proposalId) await acceptProposal(ctx, proposalId, proposal => proposal.kind === 'plan' && samePost(proposal.input.post, input.post));
  const [row] = await ctx.tx.insert(p).values({ ...input, reviewBy: reviewBy ?? LocalDate.addMonths(access.today, 12),
    declaredBy: actor(ctx), organizationId: ctx.organization.id, state: 'active' }).returning();
  if (!row) throw missing();
  await scheduleSuccessionReminder(ctx, 'plan', row.id, row.reviewBy);
  await recordAuditEvent(ctx, { action: 'succession.plan.declared', subject: { kind: planKind, id: row.id }, changes: [{ table: p, id: row.id, fields: [p.post, p.criteria, p.rationale, p.state] }] });
  return { id: row.id, version: row.version };
});

export function samePost(a: z.output<typeof planInput>['post'], b: z.output<typeof planInput>['post']) {
  return a.kind === 'position'
    ? b.kind === 'position' && a.positionId === b.positionId
    : b.kind === 'job_in_unit' && a.jobId === b.jobId && a.unitId === b.unitId;
}

export const proposePlan = defineCommand('succession.proposePlan', async (ctx, raw: z.input<typeof planInput>) => {
  const input = planInput.omit({ proposalId: true }).parse(raw);
  const proposer = await mayPropose(ctx, { post: input.post });
  const access = await lens(ctx, 'read');
  await checkCatalog(ctx, criticality.key, input.criteria, access.today);
  return submit(ctx, proposer, { kind: 'plan', input });
});

export async function requirePlan(ctx: OperationContext, access: Lens, planId: Id, lock = false) {
  if (!access.eligible.length) throw denied();
  const query = ctx.tx.select().from(p).where(and(scope(ctx, p), eq(p.id, planId)));
  const [row] = await (lock ? query.for('update') : query);
  if (!row) throw missing();
  const post = await postCover(ctx, access, row.post);
  if (!post.grants.length) throw missing();
  return { row, post };
}

export const retirePlan = defineCommand('succession.retirePlan', async (ctx, input: { planId: Id }) => {
  const access = await lens(ctx, 'manage');
  const { row, post } = await requirePlan(ctx, access, id.parse(input.planId), true);
  ctx.expectVersion(row.version);
  if (row.state !== 'active') throw refused('inactive_plan');
  const version = row.version + 1;
  await ctx.tx.update(p).set({ state: 'retired', version }).where(and(scope(ctx, p), eq(p.id, row.id)));
  const nominees = await ctx.tx.select().from(successionNomination)
    .where(and(scope(ctx, successionNomination), eq(successionNomination.planId, row.id)));
  for (const nominee of nominees) {
    const subject = await people(ctx).employment(ctx, { relationshipId: nominee.relationshipId });
    await retain(ctx, nominationClock, nominee.id, [nominee.personId], { closedOn: access.today, legalEntityId: subject?.legalEntityId });
  }
  await retain(ctx, planClock, row.id, post.incumbents.map(person => person.personId), { closedOn: access.today });
  await recordAuditEvent(ctx, { action: 'succession.plan.retired', subject: { kind: planKind, id: row.id }, changes: [{ table: p, id: row.id, fields: [p.state] }] });
  return { id: row.id, version };
});

async function planViews(ctx: OperationContext, input: { planId?: Id; unitIds?: readonly Id[]; includeRetired?: boolean; date?: LocalDate }, disclosure?: Parameters<typeof log>[5]) {
  let access = await lens(ctx, 'read');
  if (disclosure) {
    if (!ctx.can(exportCode)) throw denied();
    const scopes = (await scopesOf(ctx, { capability: exportCode })).scopes;
    access = { ...access, eligible: access.eligible.filter(grant => scopes.some(other => other.grantId === grant.grantId)) };
    if (!access.eligible.length) throw denied();
  }
  if (!access.eligible.length) return [];
  const rows = await ctx.tx.select().from(p).where(and(scope(ctx, p), input.planId ? eq(p.id, input.planId) : undefined,
    input.includeRetired ? undefined : eq(p.state, 'active'))).orderBy(p.id);
  const views = [];
  for (const row of rows) {
    if (row.state === 'retired' && !await beforeDisposal(ctx, planClock, row.id, access.today)) continue;
    try {
      const current = await postCover(ctx, access, row.post);
      if (!current.grants.length) continue;
      const post = input.date && input.date !== access.today ? await postCover(ctx, { ...access, today: LocalDate.parse(input.date), eligible: current.grants }, row.post) : current;
      if (input.unitIds && !input.unitIds.includes(post.unitId)) continue;
      const [grant] = await covering(ctx, access, [post], post.incumbents, post.grants);
      if (!grant) continue;
      const names = await people(ctx).displayNames(ctx, { personIds: post.incumbents.map(person => person.personId), purpose: 'everyday' });
      const successors = await bench(ctx, access, row.id, post.grants, post.incumbents.map(person => person.personId), disclosure);
      await log(ctx, planKind, row.id, grant, post.incumbents.map(person => person.personId), disclosure);
      views.push({ id: row.id, version: row.version, title: post.title, unit: post.name, unitId: post.unitId,
        state: row.state, criteria: row.criteria, rationale: row.rationale, reviewBy: row.reviewBy, stale: row.reviewBy < access.today,
        successorsWanted: row.successorsWanted, incumbents: post.incumbents.map(person => ({ name: names.get(person.personId) ?? null })),
        vacant: post.incumbents.length === 0, successors });
    }
    catch (error) {
      if (!(error instanceof HuvelaError) || error.code !== 'not_found') throw error;
    }
  }
  return views;
}

export const plans = defineQuery('succession.plans', (ctx, input: Parameters<typeof planViews>[1]) => planViews(ctx, input));
export const exportPlansInput = z.object({ planId: id.optional(), mode: z.enum(['export', 'print']), reason: note });
export const exportPlans = defineQuery('succession.exportPlans', (ctx, raw: z.input<typeof exportPlansInput>) => {
  const { planId, ...disclosure } = exportPlansInput.parse(raw);
  return planViews(ctx, { planId, includeRetired: Boolean(planId) }, disclosure);
});
export const plan = defineQuery('succession.plan', async (ctx, input: { planId: Id; date?: LocalDate }) =>
  (await planViews(ctx, { ...input, includeRetired: true }))[0] ?? null);

export const overview = defineQuery('succession.overview', async (ctx, input: { unitIds?: readonly Id[] }) => {
  const rows = await planViews(ctx, input);
  const named = (list: typeof rows) => list.map(({ id, title, unit }) => ({ id, title, unit }));
  const confirmed = (row: typeof rows[number]) => row.successors.filter(item => item.state === 'confirmed');
  return { noConfirmed: named(rows.filter(row => confirmed(row).length === 0)),
    nobodyReady: named(rows.filter(row => !confirmed(row).some(item => item.readyNow))),
    singleSuccessor: named(rows.filter(row => confirmed(row).length === 1)),
    pastReview: named(rows.filter(row => row.stale)) };
});
