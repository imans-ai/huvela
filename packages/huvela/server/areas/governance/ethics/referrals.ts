/**
 * Ethics Referrals: the one intake through which an area hands a matter to the
 * Ethics channel, and the handlers' worklist.
 *
 * - `referToEthics(ctx, { source: { area, ref? }, text?, shareReporter, reporterPersonId? })` is
 *   the port. It needs the area's record or a non-empty text, stores the reporter (in a table of
 *   its own) only when `shareReporter` is true, and answers the referral's id and nothing else. It
 *   checks no Permission of its own: the referring area calls it inside its own command, under its
 *   own Permission (the HR desk agent, the moderator, the comment reviewer, the triager). It is
 *   refused while the channel is not receiving (`ethics_channel_not_receiving`); the area then
 *   shows the channel's address (`ethicsChannelStatus`).
 * - `listEthicsReferrals`, `getEthicsReferral` and `takeUpEthicsReferral` are the handlers'
 *   (`huvela.ethics.handle`): nobody else reads a referral, not the referring area, not
 *   `huvela.governance.view`, not break-glass.
 *
 * The audit events name the referral only: never the text, never the reporter. The reporter is
 * never read here; revealing them is the channel's two-person procedure, not yet built.
 */
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { nextNumber } from '../../../kernel/numbering';
import type { Instant } from '../../../kernel/time';
import { notFound, refuse } from '../errors';
import { governanceToday } from '../kinds';
import { ETHICS_HANDLE, actorId, requirePermission } from '../permissions';
import { requireKnownPerson, text, userNames } from '../shared';
import { channelRow } from './channel';
import { type EthicsSource, type ReferralRecord, type ReferralState, channelStatus, referralRefusal, takeUpRefusal } from './domain/ethics';
import { ethicsProtocol, ethicsReferralKind } from './kinds';
import { governanceEthicsReferral, governanceEthicsReporter } from './schema';

export interface ReferToEthicsInput {
  /** The referring area (its folder) and, when there is one, its record. */
  readonly source: { readonly area: EthicsSource; readonly ref?: ReferralRecord | null };
  /** What the reporter wrote or agreed to pass on. */
  readonly text?: string | null;
  /** The reporter consented to their identity reaching the channel. */
  readonly shareReporter: boolean;
  /** The reporter, given only with `shareReporter`. */
  readonly reporterPersonId?: Id | null;
}

/** A row of the handlers' worklist: no text, no record id. */
export interface EthicsReferralItem {
  readonly id: Id;
  readonly protocol: string;
  readonly sourceArea: EthicsSource;
  readonly hasRecord: boolean;
  readonly hasText: boolean;
  readonly reporterShared: boolean;
  readonly receivedAt: Instant;
  readonly state: ReferralState;
  readonly version: number;
}

/** One referral as a handler opens it. */
export interface EthicsReferralView extends EthicsReferralItem {
  readonly sourceRecord: ReferralRecord | null;
  readonly text: string | null;
  readonly takenUpAt: Instant | null;
  readonly takenUpByName: string | null;
}

type ReferralRow = typeof governanceEthicsReferral.$inferSelect;

const itemOf = (row: ReferralRow): EthicsReferralItem => ({
  id: row.id,
  protocol: row.protocol,
  sourceArea: row.sourceArea,
  hasRecord: row.sourceId !== null,
  hasText: row.text !== null,
  reporterShared: row.reporterShared,
  receivedAt: row.receivedAt,
  state: row.state,
  version: row.version,
});

async function viewOf(ctx: OperationContext, row: ReferralRow): Promise<EthicsReferralView> {
  const names = await userNames(ctx, [row.takenUpBy]);
  return {
    ...itemOf(row),
    sourceRecord: row.sourceKind !== null && row.sourceId !== null ? { kind: row.sourceKind, id: row.sourceId } : null,
    text: row.text,
    takenUpAt: row.takenUpAt,
    takenUpByName: row.takenUpBy ? names.get(row.takenUpBy) ?? null : null,
  };
}

const subjectOf = (id: Id) => ({ kind: ethicsReferralKind, id });

/** Writes a referral with its audit event; the command and the demo seed (whose reporter is the story's) come here. */
export async function insertReferral(ctx: CommandContext, input: ReferToEthicsInput): Promise<{ referralId: Id }> {
  const ref = input.source.ref ?? null;
  const facts = {
    area: input.source.area,
    ref,
    text: text(input.text),
    shareReporter: input.shareReporter === true,
    reporterPersonId: input.reporterPersonId ?? null,
  };
  const refusal = referralRefusal(facts);
  if (refusal) throw refuse(refusal.code, refusal.rule, refusal.field);
  if (!channelStatus(await channelRow(ctx)).receiving) throw refuse('domain_rule_violated', 'ethics_channel_not_receiving');
  const now = ctx.clock.now();
  const protocol = await nextNumber(ctx, ethicsProtocol, { year: Number(governanceToday(ctx).slice(0, 4)) });
  const [row] = await ctx.tx.insert(governanceEthicsReferral).values({
    organizationId: ctx.organization.id,
    protocol,
    sourceArea: input.source.area,
    sourceKind: ref?.kind ?? null,
    sourceId: ref?.id ?? null,
    text: facts.text,
    reporterShared: facts.shareReporter,
    receivedAt: now,
    state: 'received',
  }).returning({ id: governanceEthicsReferral.id });
  if (facts.shareReporter && facts.reporterPersonId !== null) {
    await ctx.tx.insert(governanceEthicsReporter).values({ organizationId: ctx.organization.id, referralId: row!.id, personId: facts.reporterPersonId });
  }
  await recordAuditEvent(ctx, { action: 'governance.ethics_referral.received', subject: subjectOf(row!.id) });
  return { referralId: row!.id };
}

/** Hands a matter to the Ethics channel; answers the referral's id only. */
export const referToEthics = defineCommand('governance.referToEthics', async (ctx, input: ReferToEthicsInput): Promise<{ referralId: Id }> => {
  if (input.shareReporter && input.reporterPersonId) await requireKnownPerson(ctx, input.reporterPersonId, ['reporterPersonId']);
  return insertReferral(ctx, input);
});

/** The handlers' worklist: referrals not yet taken up first, newest first; only `states` when given. */
export const listEthicsReferrals = defineQuery('governance.listEthicsReferrals', async (ctx, input: { states?: readonly ReferralState[] | null }): Promise<{ items: EthicsReferralItem[] }> => {
  requirePermission(ctx, ETHICS_HANDLE);
  const states = input.states && input.states.length > 0 ? input.states : null;
  const rows = await ctx.tx.select().from(governanceEthicsReferral)
    .where(and(eq(governanceEthicsReferral.organizationId, ctx.organization.id), states ? inArray(governanceEthicsReferral.state, [...states]) : undefined))
    .orderBy(sql`${governanceEthicsReferral.state} = 'taken_up'`, desc(governanceEthicsReferral.receivedAt), desc(governanceEthicsReferral.protocol));
  return { items: rows.map(itemOf) };
});

async function findRow(ctx: OperationContext, id: Id, lock: boolean): Promise<ReferralRow> {
  const query = ctx.tx.select().from(governanceEthicsReferral)
    .where(and(eq(governanceEthicsReferral.organizationId, ctx.organization.id), eq(governanceEthicsReferral.id, id)));
  const [row] = lock ? await query.for('update') : await query;
  if (!row) throw notFound('ethics_referral');
  return row;
}

/** One referral, with its text and the referring area's record. */
export const getEthicsReferral = defineQuery('governance.getEthicsReferral', async (ctx, input: { id: Id }): Promise<EthicsReferralView> => {
  requirePermission(ctx, ETHICS_HANDLE);
  return viewOf(ctx, await findRow(ctx, input.id, false));
});

/** Takes a referral up with its audit event; the command and the demo seed come here. */
export async function takeUp(ctx: CommandContext, id: Id): Promise<ReferralRow> {
  const row = await findRow(ctx, id, true);
  ctx.expectVersion(row.version);
  const refusal = takeUpRefusal(row.state);
  if (refusal) throw refuse('domain_rule_violated', refusal);
  const [updated] = await ctx.tx.update(governanceEthicsReferral)
    .set({ state: 'taken_up', takenUpAt: ctx.clock.now(), takenUpBy: actorId(ctx), version: sql`${governanceEthicsReferral.version} + 1` })
    .where(eq(governanceEthicsReferral.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'governance.ethics_referral.taken_up',
    subject: subjectOf(row.id),
    changes: [{ table: governanceEthicsReferral, id: row.id, fields: [{ column: governanceEthicsReferral.state, from: row.state, to: 'taken_up' }] }],
  });
  return updated!;
}

/** Takes a received referral up into the channel's own procedure. */
export const takeUpEthicsReferral = defineCommand('governance.takeUpEthicsReferral', async (ctx, input: { id: Id }): Promise<EthicsReferralView> => {
  requirePermission(ctx, ETHICS_HANDLE);
  return viewOf(ctx, await takeUp(ctx, input.id));
});
