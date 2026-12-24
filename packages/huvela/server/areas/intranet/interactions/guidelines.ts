/**
 * The Community Guidelines and the gate before taking part.
 *
 * - `guidelines(ctx, {})`: the current version (the built-in first one, whose text is shipped in the
 *   three languages, until the Organization publishes its own) and whether the reader confirmed it.
 *   The text includes the monitoring notice: who may read what, for how long, and that it feeds
 *   nothing else.
 * - `confirmGuidelines(ctx, { version })`: the reader confirms the current version. Confirming
 *   again changes nothing; an older version is refused.
 * - `requireParticipation(ctx, { personId, spaceId, kind })`: what every post, comment and reaction
 *   checks first, in order: the current guidelines confirmed (`guidelines_required`, with the
 *   version), no Publishing Restriction covering the Space (`publishing_restricted`, with its end;
 *   reactions are not posting), and the rate limit (`rate_limited`, with the instant from which the
 *   next one is accepted). Reading is never gated.
 */
import { and, desc, eq, gt } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Duration } from '../../../kernel/quantities';
import { Instant } from '../../../kernel/time';
import { INTRANET_VIEW } from '../publications/kinds';
import { noPermission } from '../publications/errors';
import { intranetPublication } from '../publications/schema';
import { activeRestriction } from '../moderation/restrictions';
import { BUILT_IN_GUIDELINES, RATE_LIMITS, type RateLimited, rateLimit } from './domain/model';
import { guidelinesRequired, notAllowed, refuse } from './errors';
import { guidelinesKind } from './kinds';
import { intranetComment, intranetGuidelinesConfirmation, intranetGuidelinesVersion } from './schema';

export interface GuidelinesView {
  readonly version: number;
  /** The Organization's own text; `null`: the shipped text of the built-in version, in the reader's language. */
  readonly bodyHtml: string | null;
  readonly publishedAt: Instant | null;
  /** The reader confirmed this version. */
  readonly confirmed: boolean;
}

/** The current version: the Organization's latest, else the built-in one. */
export async function currentGuidelines(ctx: OperationContext): Promise<{ number: number; bodyHtml: string | null; publishedAt: Instant | null }> {
  const [row] = await ctx.tx.select().from(intranetGuidelinesVersion)
    .where(eq(intranetGuidelinesVersion.organizationId, ctx.organization.id))
    .orderBy(desc(intranetGuidelinesVersion.number)).limit(1);
  return row ? { number: row.number, bodyHtml: row.bodyHtml, publishedAt: row.publishedAt } : { number: BUILT_IN_GUIDELINES, bodyHtml: null, publishedAt: null };
}

/** Whether a person confirmed a version. */
export async function confirmedGuidelines(ctx: OperationContext, personId: Id, number: number): Promise<boolean> {
  const [row] = await ctx.tx.select({ id: intranetGuidelinesConfirmation.id }).from(intranetGuidelinesConfirmation)
    .where(and(
      eq(intranetGuidelinesConfirmation.organizationId, ctx.organization.id),
      eq(intranetGuidelinesConfirmation.personId, personId),
      eq(intranetGuidelinesConfirmation.number, number),
    ));
  return row !== undefined;
}

export const guidelines = defineQuery('intranet.guidelines', async (ctx, _input: Record<string, never>): Promise<GuidelinesView> => {
  if (!ctx.can(INTRANET_VIEW)) throw noPermission(INTRANET_VIEW);
  const current = await currentGuidelines(ctx);
  const personId = await linkedPersonOf(ctx);
  return {
    version: current.number,
    bodyHtml: current.bodyHtml,
    publishedAt: current.publishedAt,
    confirmed: personId !== null && await confirmedGuidelines(ctx, personId, current.number),
  };
});

/** Records a person's confirmation of a version, with its audit event; the command and the demo come here. */
export async function writeGuidelinesConfirmation(ctx: CommandContext, personId: Id, version: number): Promise<void> {
  const current = await currentGuidelines(ctx);
  if (version !== current.number) throw refuse('invalid_input', 'guidelines_version_not_current', ['version'], { version: current.number });
  if (await confirmedGuidelines(ctx, personId, version)) {
    await recordAuditEvent(ctx, { action: 'intranet.guidelines.already_confirmed', subject: { kind: guidelinesKind, id: personId, personId } });
    return;
  }
  const [row] = await ctx.tx.insert(intranetGuidelinesConfirmation).values({
    organizationId: ctx.organization.id,
    personId,
    number: version,
    confirmedAt: ctx.clock.now(),
  }).returning({ id: intranetGuidelinesConfirmation.id });
  await recordAuditEvent(ctx, {
    action: 'intranet.guidelines.confirmed',
    subject: { kind: guidelinesKind, id: row!.id, personId },
    changes: [{ table: intranetGuidelinesConfirmation, id: row!.id, fields: [{ column: intranetGuidelinesConfirmation.number, to: version }] }],
  });
}

export const confirmGuidelines = defineCommand('intranet.confirmGuidelines', async (ctx, input: { version: number }): Promise<GuidelinesView> => {
  if (!ctx.can(INTRANET_VIEW)) throw noPermission(INTRANET_VIEW);
  const personId = await linkedPersonOf(ctx);
  if (personId === null) throw notAllowed('no_person');
  await writeGuidelinesConfirmation(ctx, personId, input.version);
  const current = await currentGuidelines(ctx);
  return { version: current.number, bodyHtml: current.bodyHtml, publishedAt: current.publishedAt, confirmed: true };
});

/** The instants of a person's recent posts or comments, for the rate limit. */
async function recentOf(ctx: OperationContext, personId: Id, kind: RateLimited): Promise<Instant[]> {
  const since = Instant.minus(ctx.clock.now(), Duration.minutes(RATE_LIMITS[kind].minutes));
  if (kind === 'post') {
    const rows = await ctx.tx.select({ at: intranetPublication.publishedAt }).from(intranetPublication).where(and(
      eq(intranetPublication.organizationId, ctx.organization.id),
      eq(intranetPublication.kind, 'post'),
      eq(intranetPublication.authorPersonId, personId),
      gt(intranetPublication.publishedAt, since),
    ));
    return rows.map(row => row.at).filter((at): at is Instant => at !== null);
  }
  const rows = await ctx.tx.select({ at: intranetComment.postedAt }).from(intranetComment).where(and(
    eq(intranetComment.organizationId, ctx.organization.id),
    eq(intranetComment.authorPersonId, personId),
    gt(intranetComment.postedAt, since),
  ));
  return rows.map(row => row.at);
}

/** The checks before a person takes part in a Space (see the header), in order. */
export async function requireParticipation(ctx: OperationContext, input: { readonly personId: Id; readonly spaceId: Id; readonly kind: RateLimited | 'reaction' | 'edit' }): Promise<void> {
  const current = await currentGuidelines(ctx);
  if (!await confirmedGuidelines(ctx, input.personId, current.number)) throw guidelinesRequired(current.number);
  if (input.kind === 'reaction') return;
  const restriction = await activeRestriction(ctx, input.personId, input.spaceId);
  if (restriction) throw refuse('domain_rule_violated', 'publishing_restricted', null, { endsAt: restriction.endsAt, reason: restriction.reason });
  if (input.kind === 'edit') return;
  const limit = rateLimit(input.kind, await recentOf(ctx, input.personId, input.kind), ctx.clock.now());
  if (!limit.allowed) throw refuse('domain_rule_violated', 'rate_limited', null, { retryAt: limit.retryAt });
}
