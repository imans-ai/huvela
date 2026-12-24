import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { snapshotAudience } from '../../../kernel/audience';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Instant } from '../../../kernel/time';
import { INTRANET_POST, publicationKind } from '../publications/kinds';
import { readerOf } from '../publications/visibility';
import { notAllowed, notFound, refuse } from './errors';
import { requireParticipation } from './guidelines';
import { intranetPoll as table, intranetPollVote as votes } from './poll-schema';
import { findPublicationRow, resolveTarget, seesTarget } from './targets';

const pollKey = (ctx: OperationContext, id: Id) => and(eq(table.organizationId, ctx.organization.id), eq(table.publicationId, id));
const voteKey = (ctx: OperationContext, id: Id, personId: Id) => and(eq(votes.organizationId, ctx.organization.id), eq(votes.pollId, id), eq(votes.personId, personId));

async function interaction(ctx: OperationContext, id: Id) {
  const subject = await readerOf(ctx);
  if (subject.viewer.stage !== 'worker' || subject.personId === null) throw notFound('publication');
  const target = await resolveTarget(ctx, { kind: 'publication', id });
  if (!await seesTarget(ctx, subject, target) || target.publication.moderationState !== 'clear') throw notFound('publication');
  return { target, subject, personId: subject.personId };
}

async function view(ctx: OperationContext, row: typeof table.$inferSelect, personId: Id) {
  const [mine] = await ctx.tx.select({ choices: votes.choices }).from(votes).where(voteKey(ctx, row.id, personId));
  return {
    question: row.question, options: row.options, multiple: row.multiple, closesAt: row.closesAt, version: row.version,
    closed: !Instant.isAfter(row.closesAt, ctx.clock.now()), mine: mine?.choices ?? null,
    results: mine && row.voters >= 5 ? { voters: row.voters, counts: row.counts } : null,
  };
}

export const poll = defineQuery('intranet.poll', async (ctx, input: { publicationId: Id }) => {
  const { personId } = await interaction(ctx, input.publicationId);
  const [row] = await ctx.tx.select().from(table).where(pollKey(ctx, input.publicationId));
  return row ? view(ctx, row, personId) : null;
});

export const savePoll = defineCommand('intranet.savePoll', async (ctx, input: {
  publicationId: Id; question: string; options: readonly string[]; multiple: boolean; closesAt: Instant;
}) => {
  if (!ctx.can(INTRANET_POST)) throw notAllowed('cannot_post_here');
  await findPublicationRow(ctx, input.publicationId, { lock: true });
  const { personId, target, subject } = await interaction(ctx, input.publicationId);
  if (target.publication.authorPersonId !== personId) throw notAllowed('not_author');
  if (target.space.state !== 'active' || target.space.kind === 'welcome' || target.space.kind === 'representatives_board') {
    throw refuse('domain_rule_violated', 'poll_not_in_space');
  }
  if (target.publication.audienceVersionId) {
    const snapshot = await snapshotAudience(ctx, { version: target.publication.audienceVersionId, on: subject.on });
    if (snapshot.length < 10) throw refuse('domain_rule_violated', 'poll_audience_too_small');
  }
  const question = input.question.trim();
  const options = input.options.map(item => item.trim());
  if (!question || question.length > 240 || options.length < 2 || options.length > 10
    || options.some(item => !item || item.length > 120) || new Set(options).size !== options.length) {
    throw refuse('invalid_input', 'invalid_poll_options');
  }
  if (!Instant.isAfter(input.closesAt, subject.now)) throw refuse('invalid_input', 'invalid_poll_close', ['closesAt']);
  const [before] = await ctx.tx.select().from(table).where(pollKey(ctx, input.publicationId)).for('update');
  ctx.expectVersion(before?.version ?? 0);
  if (before?.frozen || (before && !Instant.isAfter(before.closesAt, subject.now))) throw refuse('domain_rule_violated', 'poll_frozen');
  const values = { question, options, multiple: input.multiple, closesAt: input.closesAt, counts: options.map(() => 0), version: (before?.version ?? 0) + 1 };
  const [row] = before
    ? await ctx.tx.update(table).set(values).where(pollKey(ctx, input.publicationId)).returning()
    : await ctx.tx.insert(table).values({ organizationId: ctx.organization.id, publicationId: input.publicationId, ...values }).returning();
  await recordAuditEvent(ctx, { action: 'intranet.poll.saved', subject: { kind: publicationKind, id: input.publicationId }, changes: [{ table, id: row!.id, fields: [table.question, table.options, table.closesAt] }] });
  return view(ctx, row!, personId);
});

export const castPollVote = defineCommand('intranet.castPollVote', async (ctx, input: { publicationId: Id; version: number; choices: readonly number[] }) => {
  if (!ctx.can(INTRANET_POST)) throw notAllowed('cannot_post_here');
  await findPublicationRow(ctx, input.publicationId, { lock: true });
  const { personId, target } = await interaction(ctx, input.publicationId);
  await requireParticipation(ctx, { personId, spaceId: target.space.id, kind: 'reaction' });
  const [row] = await ctx.tx.select().from(table).where(pollKey(ctx, input.publicationId)).for('update');
  if (!row) throw notFound('publication');
  if (row.version !== input.version) throw refuse('domain_rule_violated', 'poll_changed');
  if (target.space.state !== 'active' || !Instant.isAfter(row.closesAt, ctx.clock.now())) throw refuse('domain_rule_violated', 'poll_closed');
  const choices = [...new Set(input.choices)];
  if (!choices.length || choices.length !== input.choices.length || (!row.multiple && choices.length !== 1)
    || choices.some(choice => !Number.isInteger(choice) || choice < 0 || choice >= row.options.length)) {
    throw refuse('invalid_input', 'invalid_poll_vote', ['choices']);
  }
  const [vote] = await ctx.tx.insert(votes).values({ organizationId: ctx.organization.id, pollId: row.id, personId, choices }).onConflictDoNothing().returning({ id: votes.id });
  if (!vote) throw refuse('domain_rule_violated', 'poll_already_voted');
  const count = { voters: row.voters + 1, counts: row.counts.map((value, index) => value + Number(choices.includes(index))) };
  await ctx.tx.update(table).set({ ...count, frozen: true }).where(pollKey(ctx, input.publicationId));
  await recordAuditEvent(ctx, { action: 'intranet.poll.voted', subject: { kind: publicationKind, id: input.publicationId }, changes: [
    { table: votes, id: vote.id, fields: [votes.pollId] }, { table, id: row.id, fields: [table.voters] },
  ] });
  return view(ctx, { ...row, ...count }, personId);
});

export async function disposePoll(ctx: OperationContext, publicationId: Id): Promise<void> {
  const [row] = await ctx.tx.select({ id: table.id }).from(table).where(pollKey(ctx, publicationId)).for('update');
  if (!row) return;
  await ctx.tx.delete(votes).where(and(eq(votes.organizationId, ctx.organization.id), eq(votes.pollId, row.id)));
  await ctx.tx.delete(table).where(pollKey(ctx, publicationId));
}

export async function exportPollVotes(ctx: OperationContext, personId: Id) {
  return ctx.tx.select({ publicationId: table.publicationId, choices: votes.choices, options: table.options, question: table.question })
    .from(votes).innerJoin(table, and(eq(table.organizationId, votes.organizationId), eq(table.id, votes.pollId)))
    .where(and(eq(votes.organizationId, ctx.organization.id), eq(votes.personId, personId)));
}

export async function erasePollVotes(ctx: OperationContext, personId: Id): Promise<void> {
  const own = await ctx.tx.select({ pollId: votes.pollId }).from(votes).where(and(eq(votes.organizationId, ctx.organization.id), eq(votes.personId, personId)));
  for (const { pollId } of own) {
    const key = and(eq(table.organizationId, ctx.organization.id), eq(table.id, pollId));
    const [row] = await ctx.tx.select().from(table).where(key).for('update');
    if (!row) continue;
    const [removed] = await ctx.tx.delete(votes).where(voteKey(ctx, pollId, personId)).returning({ choices: votes.choices });
    if (removed && Instant.isAfter(row.closesAt, ctx.clock.now())) {
      await ctx.tx.update(table).set({ voters: row.voters - 1, counts: row.counts.map((count, index) => count - Number(removed.choices.includes(index))) }).where(key);
    }
  }
}
