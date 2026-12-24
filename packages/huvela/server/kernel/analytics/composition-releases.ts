import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { exemptFromAudit, recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import { Id, newId, subjectKinds } from '../ids';
import { defineEventType, publish } from '../outbox';
import { defineWorkKind, schedule } from '../scheduler';
import { isDemoOrganization } from '../seeding';
import { Instant, LocalDate, TimeZone, today } from '../time';
import { analyticsCompositionRelease } from './schema';

const quarterCode = z.string().regex(/^[1-9]\d{3}-Q[1-4]$/);
const yearCode = z.string().regex(/^[1-9]\d{3}$/);
const selection = {
  scope: z.discriminatedUnion('kind', [z.object({ kind: z.literal('organization') }).strict(), z.object({ kind: z.literal('legal_entity'), legalEntityId: Id.schema }).strict()]),
  dimension: z.string().regex(/^(self_identification|statutory_declaration)\.[a-z][a-z0-9_]*$/i).max(100),
  by: z.enum(['legal_entity', 'kind']).nullish(),
};
const releaseInput = z.discriminatedUnion('purpose', [
  z.object({ ...selection, purpose: z.literal('workforce_composition'), period: quarterCode }).strict(),
  z.object({ ...selection, purpose: z.literal('workforce_flows'), flow: z.enum(['hires', 'exits']), period: yearCode }).strict(),
]);
export type CompositionReleaseInput = z.infer<typeof releaseInput>;

/** Only released cells cross the port, never source records, member lists, or population pins. */
export interface CompositionRelease {
  readonly id: Id;
  readonly purpose: string;
  readonly scope: CompositionReleaseInput['scope'];
  readonly dimension: string;
  readonly by: 'kind' | 'legal_entity' | null;
  readonly flow: 'hires' | 'exits' | null;
  readonly period: string;
  readonly referenceOn: LocalDate;
  readonly outcome: 'released' | 'insufficient' | 'stands' | 'withheld';
  readonly reason: string | null;
  readonly standing: { readonly id: Id; readonly period: string; readonly releasedAt: Instant } | null;
  readonly minimum: number;
  readonly algorithm: string;
  readonly releasedAt: Instant;
  readonly erased: boolean;
  readonly cells: readonly { readonly category: string | null; readonly by: string | null; readonly decision: 'shown' | 'hidden'; readonly reason: string | null; readonly count: number | null }[];
}

interface CompositionReleasePort {
  read(ctx: OperationContext, input: CompositionReleaseInput, published: boolean): Promise<CompositionRelease | null>;
  prepare(ctx: CommandContext, period: string): Promise<void>;
}

let provider: CompositionReleasePort | undefined;
export function registerCompositionReleasePort(port: CompositionReleasePort): void {
  provider = port;
}

export const compositionReleaseKind = 'analytics_composition_release';
const SUBJECT = Id.parse('00000000-0000-4000-8000-000000000002');
const UTC = TimeZone.parse('UTC');
export const compositionReleaseWork = defineWorkKind('analytics.compositionRelease', z.object({ period: quarterCode }));
const compositionReleaseStored = defineEventType('analytics.compositionRelease.stored.v1', z.object({ period: quarterCode }));

function quarterEnd(period: string): LocalDate {
  const month = 3 * Number(period.at(-1));
  return LocalDate.endOfMonth(LocalDate.parse(`${period.slice(0, 4)}-${String(month).padStart(2, '0')}-01`));
}

const dueOn = (period: string): LocalDate => LocalDate.addDays(quarterEnd(period), 5);

function closedQuarters(on: LocalDate, count: number, publishable: boolean): string[] {
  let year = Number(on.slice(0, 4));
  let quarter = Math.ceil(Number(on.slice(5, 7)) / 3);
  const periods: string[] = [];
  while (periods.length < count) {
    const period = `${year}-Q${quarter}`;
    if (publishable ? dueOn(period) <= on : quarterEnd(period) < on) periods.push(period);
    quarter -= 1;
    if (quarter === 0) {
      quarter = 4;
      year -= 1;
    }
  }
  return periods;
}

const published = async (ctx: OperationContext, period: string): Promise<boolean> => {
  const [row] = await ctx.tx.select({ id: analyticsCompositionRelease.id }).from(analyticsCompositionRelease).where(and(
    eq(analyticsCompositionRelease.organizationId, ctx.organization.id), eq(analyticsCompositionRelease.period, period),
  ));
  return row !== undefined;
};

export const compositionRelease = defineQuery('analytics.compositionRelease', async (ctx, input: CompositionReleaseInput): Promise<CompositionRelease | null> => {
  const parsed = releaseInput.safeParse(input);
  if (!parsed.success) throw new HuvelaError('invalid_input');
  if (!provider) return null;
  const request = parsed.data;
  const period = request.purpose === 'workforce_composition' ? request.period : `${request.period}-Q4`;
  const available = request.scope.kind === 'organization' && request.by == null && dueOn(period) <= today(ctx.clock, UTC) && await published(ctx, period);
  return provider.read(ctx, request, available);
});

export const discoverCompositionRelease = defineCommand('analytics.discoverCompositionRelease', async (ctx, _input: undefined) => {
  const [period] = closedQuarters(today(ctx.clock, UTC), 1, false);
  if (provider && period && !await published(ctx, period)) {
    await schedule(ctx, compositionReleaseWork, {
      subject: { kind: subjectKinds.parse(compositionReleaseKind), id: SUBJECT },
      key: period, due: Instant.parse(`${dueOn(period)}T00:00:00Z`), payload: { period },
    });
  }
  exemptFromAudit(ctx, { reason: 'quarter-close scheduling is kernel bookkeeping' });
});

async function publishQuarter(ctx: CommandContext, period: string): Promise<void> {
  if (!provider || dueOn(period) > today(ctx.clock, UTC)) return;
  const id = newId();
  const [checkpoint] = await ctx.tx.insert(analyticsCompositionRelease).values({ id, organizationId: ctx.organization.id, period, publishedAt: ctx.clock.now() })
    .onConflictDoNothing({ target: [analyticsCompositionRelease.organizationId, analyticsCompositionRelease.period] }).returning({ id: analyticsCompositionRelease.id });
  if (!checkpoint) return;
  await provider.prepare(ctx, period);
  const subject = { kind: subjectKinds.parse(compositionReleaseKind), id };
  await recordAuditEvent(ctx, {
    action: 'analytics.composition_release.stored', subject,
    changes: [{ table: analyticsCompositionRelease, id, fields: [{ column: analyticsCompositionRelease.period, to: period }, analyticsCompositionRelease.publishedAt] }],
  });
  await publish(ctx, compositionReleaseStored, { subject, data: { period } });
}

/** Scheduler-only; the handler runs in the same transaction as the publication checkpoint. */
export async function captureCompositionRelease(ctx: CommandContext, period: string): Promise<void> {
  if (ctx.actor.kind !== 'machine' || ctx.actor.actsAsUserId || !['job:huvela.scheduler.tick', 'job:huvela.scheduler.wake'].includes(ctx.actor.principalId)) {
    throw new HuvelaError('no_access');
  }
  await publishQuarter(ctx, period);
}

export async function seedCompositionReleases(ctx: CommandContext, anchor: LocalDate): Promise<void> {
  if (!await isDemoOrganization(ctx)) return;
  for (const period of closedQuarters(anchor, 4, true).reverse()) await publishQuarter(ctx, period);
}

const screenDimension = z.enum(['race', 'gender_identity', 'sexual_orientation', 'disability']);
export const diversitySelection = z.object({ period: quarterCode.optional(), dimension: screenDimension.default('race') });
export const diversityReleases = defineQuery('analytics.diversityReleases', async (ctx, input: z.infer<typeof diversitySelection>) => {
  const periods = closedQuarters(today(ctx.clock, UTC), 8, true);
  const period = input.period ?? periods[0]!;
  const release = await compositionRelease(ctx, { purpose: 'workforce_composition', scope: { kind: 'organization' }, dimension: `self_identification.${input.dimension}`, period });
  return { periods, release };
});
