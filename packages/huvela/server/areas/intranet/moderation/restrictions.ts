/**
 * The Publishing Restriction: a time-limited bar on one Person posting and commenting, in one Space
 * or in every Space, set by moderation. Reading, reactions and required confirmations are
 * untouched. It is not a disciplinary record: it is not on the Person Record, it feeds no other
 * area, and it is in the person's own data export.
 *
 * - `restrictPublishing(ctx, { personId, spaceId?, days, reason, note?, caseId? })`: at most 30
 *   days, with a reason from the closed list, shown to the person. One Space: active at once. Every
 *   Space: proposed, and active only once a second moderator confirms it with
 *   `restrictPublishing(ctx, { confirm: id })`.
 * - `endRestriction(ctx, { id, reason? })`: ends it early (send its version).
 * - `activeRestriction(ctx, personId, spaceId)`: the restriction that bars the person there now.
 *
 * An ended restriction stays as a record; the end of its days is evaluated when it is read.
 */
import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { people } from '../../../kernel/people-port';
import type { Instant } from '../../../kernel/time';
import { INTRANET_MODERATE } from '../publications/kinds';
import { type PersonLabel, personLabels } from '../publications/names';
import { findSpace } from '../spaces/spaces';
import { NOTE_MAX, RESTRICTION_REASONS, type RestrictionReason, type RestrictionState, restrictionBars, restrictionEnd } from './domain/model';
import { noPermission, notAllowed, notFound, refuse } from './errors';
import { restrictionKind } from './kinds';
import { intranetPublishingRestriction } from './schema';
import { restrictedType } from './signals';

export type RestrictionRow = typeof intranetPublishingRestriction.$inferSelect;

export interface RestrictionView {
  readonly id: Id;
  readonly person: PersonLabel;
  readonly space: { readonly id: Id; readonly name: string } | null;
  readonly reason: RestrictionReason;
  readonly note: string | null;
  readonly state: RestrictionState;
  /** Active, and its days have not run out. */
  readonly inForce: boolean;
  readonly days: number;
  readonly startsAt: Instant;
  readonly endsAt: Instant;
  readonly endedAt: Instant | null;
  readonly caseId: Id | null;
  /** An every-Space restriction waits for a second moderator, who is not the one who proposed it. */
  readonly canConfirm: boolean;
  readonly version: number;
}

export const actorUserOf = (ctx: OperationContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`);

/** The restriction that bars a person in a Space now, if any. */
export async function activeRestriction(ctx: OperationContext, personId: Id, spaceId: Id): Promise<RestrictionRow | null> {
  const rows = await ctx.tx.select().from(intranetPublishingRestriction).where(and(
    eq(intranetPublishingRestriction.organizationId, ctx.organization.id),
    eq(intranetPublishingRestriction.personId, personId),
    eq(intranetPublishingRestriction.state, 'active'),
    or(isNull(intranetPublishingRestriction.spaceId), eq(intranetPublishingRestriction.spaceId, spaceId)),
  ));
  const now = ctx.clock.now();
  return rows.find(row => restrictionBars(row, now)) ?? null;
}

/** A restriction on every Space that bars the person now, if any. */
export async function allSpacesRestriction(ctx: OperationContext, personId: Id): Promise<RestrictionRow | null> {
  const rows = await ctx.tx.select().from(intranetPublishingRestriction).where(and(
    eq(intranetPublishingRestriction.organizationId, ctx.organization.id),
    eq(intranetPublishingRestriction.personId, personId),
    eq(intranetPublishingRestriction.state, 'active'),
    isNull(intranetPublishingRestriction.spaceId),
  ));
  const now = ctx.clock.now();
  return rows.find(row => restrictionBars(row, now)) ?? null;
}

/** The views of some restrictions. */
export async function restrictionViews(ctx: OperationContext, rows: readonly RestrictionRow[]): Promise<RestrictionView[]> {
  const labels = await personLabels(ctx, rows.map(row => row.personId));
  const now = ctx.clock.now();
  const views: RestrictionView[] = [];
  for (const row of rows) {
    const space = row.spaceId ? await findSpace(ctx, row.spaceId) : null;
    views.push({
      id: row.id,
      person: labels.get(row.personId)!,
      space: space ? { id: space.id, name: space.name } : null,
      reason: row.reason,
      note: row.note,
      state: row.state,
      inForce: restrictionBars(row, now),
      days: row.days,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      endedAt: row.endedAt,
      caseId: row.caseId,
      canConfirm: row.state === 'proposed' && row.setByUserId !== actorUserOf(ctx),
      version: row.version,
    });
  }
  return views;
}

/** The restrictions moderation follows: proposed and active ones, and those that ended in the last 30 days. */
export async function currentRestrictions(ctx: OperationContext, options: { readonly personIds?: readonly Id[] } = {}): Promise<RestrictionView[]> {
  const rows = await ctx.tx.select().from(intranetPublishingRestriction).where(and(
    eq(intranetPublishingRestriction.organizationId, ctx.organization.id),
    options.personIds ? inArray(intranetPublishingRestriction.personId, [...options.personIds]) : undefined,
  )).orderBy(desc(intranetPublishingRestriction.startsAt));
  return restrictionViews(ctx, rows.slice(0, 50));
}

export type RestrictPublishingInput
  = | {
    readonly personId: Id;
    readonly spaceId?: Id | null;
    readonly days: number;
    readonly reason: RestrictionReason;
    readonly note?: string | null;
    readonly caseId?: Id | null;
  }
  | { readonly confirm: Id };

async function findRestriction(ctx: OperationContext, id: Id): Promise<RestrictionRow> {
  const [row] = await ctx.tx.select().from(intranetPublishingRestriction)
    .where(and(eq(intranetPublishingRestriction.organizationId, ctx.organization.id), eq(intranetPublishingRestriction.id, id))).for('update');
  if (!row) throw notFound('publishing_restriction');
  return row;
}

async function tell(ctx: CommandContext, row: RestrictionRow): Promise<void> {
  await emit(ctx, {
    type: restrictedType,
    recipients: [{ personId: row.personId }],
    subject: { kind: restrictionKind, id: row.id, personId: row.personId },
    params: { endsAt: row.endsAt },
    key: `intranet.restricted:${row.id}`,
  });
}

/** Writes a new restriction, with its audit event; the command and the demo come here. */
export async function writeRestriction(ctx: CommandContext, input: Exclude<RestrictPublishingInput, { confirm: Id }>): Promise<RestrictionRow> {
  if (!RESTRICTION_REASONS.includes(input.reason)) throw refuse('invalid_input', 'unknown_restriction_reason', ['reason']);
  const now = ctx.clock.now();
  const endsAt = restrictionEnd(now, input.days);
  if (endsAt === null) throw refuse('invalid_input', 'restriction_days', ['days'], { max: 30 });
  const note = input.note?.trim() || null;
  if (note && note.length > NOTE_MAX) throw refuse('invalid_input', 'note_too_long', ['note'], { max: NOTE_MAX });
  if (!(await people(ctx).relationshipHistory(ctx, { personId: input.personId })).length) throw refuse('invalid_input', 'unknown_person', ['personId']);
  const spaceId = input.spaceId ?? null;
  if (spaceId) await findSpace(ctx, spaceId);
  const actorPerson = await linkedPersonOf(ctx);
  if (actorPerson === input.personId) throw notAllowed('restrict_self');
  const [row] = await ctx.tx.insert(intranetPublishingRestriction).values({
    organizationId: ctx.organization.id,
    personId: input.personId,
    spaceId,
    caseId: input.caseId ?? null,
    reason: input.reason,
    note,
    // One Space: in force at once. Every Space takes a second person.
    state: spaceId ? 'active' : 'proposed',
    days: input.days,
    startsAt: now,
    endsAt,
    setByUserId: actorUserOf(ctx),
    setByPersonId: actorPerson,
  }).returning();
  await recordAuditEvent(ctx, {
    action: spaceId ? 'intranet.restriction.set' : 'intranet.restriction.proposed',
    subject: { kind: restrictionKind, id: row!.id, personId: input.personId },
    reason: input.reason,
    changes: [{ table: intranetPublishingRestriction, id: row!.id, fields: [{ column: intranetPublishingRestriction.state, to: row!.state }, { column: intranetPublishingRestriction.endsAt, to: endsAt }] }],
  });
  if (row!.state === 'active') await tell(ctx, row!);
  return row!;
}

/** A second moderator confirms an every-Space restriction; it runs from now for its days. */
export async function confirmRestriction(ctx: CommandContext, id: Id): Promise<RestrictionRow> {
  const row = await findRestriction(ctx, id);
  ctx.expectVersion(row.version);
  if (row.state !== 'proposed') throw refuse('domain_rule_violated', 'restriction_not_proposed');
  if (row.setByUserId === actorUserOf(ctx)) throw notAllowed('second_person_required');
  if (await linkedPersonOf(ctx) === row.personId) throw notAllowed('restrict_self');
  const now = ctx.clock.now();
  const endsAt = restrictionEnd(now, row.days)!;
  const [updated] = await ctx.tx.update(intranetPublishingRestriction)
    .set({ state: 'active', startsAt: now, endsAt, confirmedByUserId: actorUserOf(ctx), version: row.version + 1 })
    .where(eq(intranetPublishingRestriction.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: 'intranet.restriction.set',
    subject: { kind: restrictionKind, id: row.id, personId: row.personId },
    reason: row.reason,
    changes: [{ table: intranetPublishingRestriction, id: row.id, fields: [{ column: intranetPublishingRestriction.state, from: row.state, to: 'active' }] }],
  });
  await tell(ctx, updated!);
  return updated!;
}

/** Restricts a person's posting, or confirms an every-Space restriction another moderator proposed. */
export const restrictPublishing = defineCommand('intranet.restrictPublishing', async (ctx, input: RestrictPublishingInput): Promise<RestrictionView> => {
  if (!ctx.can(INTRANET_MODERATE)) throw noPermission(INTRANET_MODERATE);
  const row = 'confirm' in input ? await confirmRestriction(ctx, input.confirm) : await writeRestriction(ctx, input);
  return (await restrictionViews(ctx, [row]))[0]!;
});

/** Ends a restriction before its days run out, with its audit event; the command and the demo come here. */
export async function writeRestrictionEnd(ctx: CommandContext, id: Id, reason: string | null): Promise<RestrictionRow> {
  const row = await findRestriction(ctx, id);
  ctx.expectVersion(row.version);
  if (row.state === 'ended') throw refuse('domain_rule_violated', 'restriction_ended');
  const text = reason?.trim() || null;
  if (text && text.length > NOTE_MAX) throw refuse('invalid_input', 'note_too_long', ['reason'], { max: NOTE_MAX });
  const [updated] = await ctx.tx.update(intranetPublishingRestriction)
    .set({ state: 'ended', endedAt: ctx.clock.now(), endReason: text, version: row.version + 1 })
    .where(eq(intranetPublishingRestriction.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: 'intranet.restriction.ended',
    subject: { kind: restrictionKind, id: row.id, personId: row.personId },
    ...(text ? { reason: text } : {}),
    changes: [{ table: intranetPublishingRestriction, id: row.id, fields: [{ column: intranetPublishingRestriction.state, from: row.state, to: 'ended' }] }],
  });
  return updated!;
}

export const endRestriction = defineCommand('intranet.endRestriction', async (ctx, input: { id: Id; reason?: string | null }): Promise<RestrictionView> => {
  if (!ctx.can(INTRANET_MODERATE)) throw noPermission(INTRANET_MODERATE);
  const row = await writeRestrictionEnd(ctx, input.id, input.reason ?? null);
  return (await restrictionViews(ctx, [row]))[0]!;
});
