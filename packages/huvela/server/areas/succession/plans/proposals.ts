import { and, eq, sql } from 'drizzle-orm';
import { readWithAccess } from '../../../kernel/access';
import { recordAuditEvent, writeAccessLog } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineQuery } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { type Lens, covering, denied, lens, log, missing, postCover, proposeCode, scope, unitPlace } from '../access';
import { type Proposal, id as parseId } from '../model';
import { successionProposal as p } from './schema';

export const proposalKind = defineSubjectKind('succession_proposal');
export const proposerRule = {
  id: 'succession.proposer', subjectKind: proposalKind, roles: { succession_proposer: ['talent'] as const }, capabilities: [proposeCode],
  members: (ctx: OperationContext, personId: Id) => sql`select ${p.id}, 'succession_proposer'::text, '-infinity'::date, null::date from ${p} where ${scope(ctx, p)} and ${p.proposerPersonId} = ${personId}`,
};

export async function submit(ctx: CommandContext, proposerPersonId: Id, submission: Proposal) {
  ctx.expectVersion(0);
  const [row] = await ctx.tx.insert(p).values({ organizationId: ctx.organization.id, proposerPersonId, submission, state: 'proposed' }).returning();
  if (!row) throw missing();
  await recordAuditEvent(ctx, { action: 'succession.proposal.submitted', subject: { kind: proposalKind, id: row.id }, changes: [{ table: p, id: row.id, fields: [p.submission] }] });
  return { id: row.id, version: row.version, state: row.state };
}

export async function acceptProposal(ctx: CommandContext, id: Id, matches: (proposal: Proposal) => boolean) {
  const where = and(scope(ctx, p), eq(p.id, id), eq(p.state, 'proposed'));
  const [row] = await ctx.tx.select().from(p).where(where).for('update');
  if (!row || !matches(row.submission) || !(await proposalCover(ctx, await lens(ctx, 'manage'), row)).length) throw missing();
  await ctx.tx.update(p).set({ state: 'accepted', version: row.version + 1 }).where(where);
  await recordAuditEvent(ctx, { action: 'succession.proposal.accepted', subject: { kind: proposalKind, id }, changes: [{ table: p, id, fields: [p.state] }] });
  return row;
}

async function proposalCover(ctx: OperationContext, access: Lens, row: typeof p.$inferSelect) {
  if (row.proposerPersonId === access.personId) return [];
  const submission = row.submission;
  const input = submission.input;
  const subject = 'relationshipId' in input ? await people(ctx).employment(ctx, { relationshipId: input.relationshipId }) : null;
  if ('relationshipId' in input && !subject) return [];
  try {
    const grants = 'post' in input ? (await postCover(ctx, access, input.post)).grants : access.eligible;
    const places = submission.kind === 'membership' ? [await unitPlace(ctx, submission.input.unitId, access.today)] : [];
    return covering(ctx, access, places, subject ? [subject] : [], grants);
  }
  catch (error) {
    if (error instanceof HuvelaError && error.code === 'not_found') return [];
    throw error;
  }
}

export const plannerProposals = defineQuery('succession.plannerProposals', async (ctx, _input: Record<string, never>) => {
  const read = await lens(ctx, 'read');
  const manage = await lens(ctx, 'manage');
  const access = { ...read, eligible: read.eligible.filter(grant => manage.eligible.some(other => other.grantId === grant.grantId)) };
  if (!access.eligible.length) return [];
  const rows = await ctx.tx.select().from(p).where(and(scope(ctx, p), eq(p.state, 'proposed'))).orderBy(p.id);
  const views = [];
  for (const row of rows) {
    const [grant] = await proposalCover(ctx, access, row);
    if (!grant) continue;
    await log(ctx, proposalKind, row.id, grant, [row.proposerPersonId]);
    views.push({ id: row.id, version: row.version, submission: row.submission });
  }
  return views;
});

export async function pendingProposal(ctx: CommandContext, proposalId: Id) {
  const access = await lens(ctx, 'manage');
  if (!access.eligible.length) throw denied();
  const where = and(scope(ctx, p), eq(p.id, parseId.parse(proposalId)));
  const [row] = await ctx.tx.select().from(p).where(where);
  if (!row || !(await proposalCover(ctx, access, row)).length) throw missing();
  ctx.expectVersion(row.version);
  if (row.state !== 'proposed') throw missing();
  return row;
}

export async function declineProposal(ctx: CommandContext, row: typeof p.$inferSelect) {
  const version = row.version + 1;
  const [updated] = await ctx.tx.update(p).set({ state: 'declined', version })
    .where(and(scope(ctx, p), eq(p.id, row.id), eq(p.version, row.version))).returning({ id: p.id });
  if (!updated) throw new HuvelaError('version_conflict');
  await recordAuditEvent(ctx, { action: 'succession.proposal.declined', subject: { kind: proposalKind, id: row.id }, changes: [{ table: p, id: row.id, fields: [p.state] }] });
  return { id: row.id, version };
}

export const myProposals = defineQuery('succession.myProposals', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(proposeCode)) throw denied();
  const rows = await readWithAccess(ctx, { capability: proposeCode, subjectKind: proposalKind,
    subject: { person: p.proposerPersonId, record: p.id }, tables: p,
    query: ({ where, select }) => ctx.tx.select({ id: p.id, kind: sql<Proposal['kind']>`${p.submission}->>'kind'`, state: p.state, version: p.version, ...select }).from(p).where(and(scope(ctx, p), where)),
  });
  const own = rows.filter(row => row.accessInvolvement?.role === 'succession_proposer');
  if (own.length) await writeAccessLog(ctx, { allowedBy: { rule: proposerRule.id }, access: 'read', dataClasses: ['talent'],
    subjects: { kind: proposalKind, ids: own.map(row => row.id), query: { capability: proposeCode } } });
  return own.map(({ id, kind, state, version }) => ({ id, kind, state, version }));
});
