/**
 * Punch Policies (ADR 0045): one immutable version per change, per Establishment. A punch pins the
 * version it was taken under; an Establishment without a policy uses the defaults (browser and
 * phone punch, nothing captured).
 *
 * - `currentPunchPolicy(ctx, { establishmentId })` (internal to the area).
 * - `savePunchPolicy(ctx, input)`: a new version, refused when it captures anything without a
 *   notice, or coordinates or a photo without a recorded impact assessment.
 * - `punchPolicies(ctx, {})`: the current version of every Establishment that has one.
 *
 * Host Permission `huvela.timeclock.manage` on the routes. A policy is not personal data.
 */
import { and, desc, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getEstablishment, getWorkLocation } from '../../../kernel/structure';
import type { Instant } from '../../../kernel/time';
import { DEFAULT_POLICY, type PolicyShape, policyProblems } from './domain/policy';
import { punchPolicyKind } from './kinds';
import { type LocationMode, type PhotoMode, type PunchMethod, timeclockPunchPolicy } from './schema';
import { type PunchZone, punchZonesInput } from './zones';

type PolicyRow = typeof timeclockPunchPolicy.$inferSelect;

export interface PunchPolicyView extends PolicyShape {
  /** `null` for the defaults of an Establishment that has no policy. */
  readonly id: Id | null;
  readonly establishmentId: Id;
  readonly version: number;
  readonly zones: readonly PunchZone[];
  readonly recordedAt: Instant | null;
}

function viewOf(row: PolicyRow): PunchPolicyView {
  return {
    id: row.id,
    establishmentId: row.establishmentId,
    version: row.version,
    methods: row.methods,
    location: row.location,
    zones: row.zones,
    photo: row.photo,
    noticeText: row.noticeText,
    assessmentRecorded: row.assessmentRecordedBy !== null,
    evidenceRetentionMonths: row.evidenceRetentionMonths,
    recordedAt: row.recordedAt,
  };
}

/** The policy in force for an Establishment now: its latest version, or the defaults. */
export async function currentPunchPolicy(ctx: OperationContext, input: { establishmentId: Id | null }): Promise<PunchPolicyView> {
  if (input.establishmentId === null) return { ...DEFAULT_POLICY, zones: [], id: null, establishmentId: '' as Id, version: 0, recordedAt: null };
  const [row] = await ctx.tx.select().from(timeclockPunchPolicy)
    .where(and(eq(timeclockPunchPolicy.organizationId, ctx.organization.id), eq(timeclockPunchPolicy.establishmentId, input.establishmentId)))
    .orderBy(desc(timeclockPunchPolicy.version))
    .limit(1);
  return row ? viewOf(row) : { ...DEFAULT_POLICY, zones: [], id: null, establishmentId: input.establishmentId, version: 0, recordedAt: null };
}

export interface SavePunchPolicyInput {
  readonly establishmentId: Id;
  readonly methods: readonly PunchMethod[];
  readonly location: LocationMode;
  /** Omitting zones keeps the preceding version's configuration. */
  readonly zones?: readonly PunchZone[];
  readonly photo: PhotoMode;
  readonly noticeText?: string | null;
  /** Required for `coordinates` or a photo: the administrator states that an impact assessment exists. */
  readonly assessmentNote?: string | null;
  readonly evidenceRetentionMonths?: number;
}

/** Saves a new version of an Establishment's Punch Policy (send `If-Match` with the version read; 0 for none). */
export const savePunchPolicy = defineCommand('timeclock.savePunchPolicy', async (ctx, input: SavePunchPolicyInput): Promise<PunchPolicyView> => {
  if (!ctx.can('huvela.timeclock.manage')) throw new HuvelaError('no_permission');
  const establishment = await getEstablishment(ctx, { id: input.establishmentId });
  const current = await currentPunchPolicy(ctx, { establishmentId: input.establishmentId });
  ctx.expectVersion(current.version);
  const parsedZones = punchZonesInput.safeParse(input.zones ?? current.zones);
  if (!parsedZones.success || new Set(parsedZones.data.map(zone => zone.name)).size !== parsedZones.data.length) {
    throw new HuvelaError('invalid_input', { i18nKey: 'huvela.timeclock.capture.errors.invalid_zones', details: { rule: 'invalid_zones' } });
  }
  if (input.zones !== undefined) {
    for (const id of new Set(parsedZones.data.map(zone => zone.workLocationId))) {
      const workLocation = await getWorkLocation(ctx, { id });
      if (!workLocation.active || workLocation.establishmentId !== establishment.id) {
        throw new HuvelaError('invalid_input', { i18nKey: 'huvela.timeclock.capture.errors.invalid_zones', details: { rule: 'invalid_zones' } });
      }
    }
  }
  const assessmentNote = input.assessmentNote?.trim() || null;
  const shape: PolicyShape = {
    methods: [...new Set(input.methods)],
    location: input.location,
    photo: input.photo,
    noticeText: input.noticeText?.trim() || null,
    assessmentRecorded: assessmentNote !== null,
    evidenceRetentionMonths: input.evidenceRetentionMonths ?? DEFAULT_POLICY.evidenceRetentionMonths,
  };
  const problems = policyProblems(shape);
  if (problems.length > 0) {
    const field: Record<string, string> = { notice_required: 'noticeText', assessment_required: 'assessmentNote', retention_out_of_bounds: 'evidenceRetentionMonths', no_method: 'methods' };
    throw new HuvelaError('invalid_input', {
      i18nKey: `huvela.timeclock.capture.errors.${problems[0]}`,
      message: `timeclock: the punch policy breaks ${problems.join(', ')}`,
      details: { issues: problems.map(problem => ({ path: [field[problem] ?? problem], code: problem, message: `huvela.timeclock.capture.errors.${problem}` })) },
    });
  }
  const by = ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId;
  const [row] = await ctx.tx.insert(timeclockPunchPolicy).values({
    organizationId: ctx.organization.id,
    legalEntityId: establishment.legalEntityId,
    establishmentId: input.establishmentId,
    version: current.version + 1,
    methods: shape.methods,
    location: shape.location,
    zones: parsedZones.data,
    photo: shape.photo,
    noticeText: shape.noticeText,
    assessmentRecordedBy: assessmentNote === null ? null : by,
    assessmentNote,
    evidenceRetentionMonths: shape.evidenceRetentionMonths,
    recordedAt: ctx.clock.now(),
    recordedBy: by,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'timeclock.punch_policy.saved',
    subject: { kind: punchPolicyKind, id: row!.id, legalEntityId: establishment.legalEntityId },
    changes: [{
      table: timeclockPunchPolicy,
      id: row!.id,
      fields: [
        { column: timeclockPunchPolicy.location, from: current.location, to: shape.location },
        { column: timeclockPunchPolicy.photo, from: current.photo, to: shape.photo },
        timeclockPunchPolicy.methods,
        timeclockPunchPolicy.zones,
        timeclockPunchPolicy.noticeText,
      ],
    }],
  });
  return viewOf(row!);
});

/** The current Punch Policy of every Establishment that has one. */
export const punchPolicies = defineQuery('timeclock.punchPolicies', async (ctx, _input: Record<string, never>): Promise<{ readonly items: readonly PunchPolicyView[] }> => {
  if (!ctx.can('huvela.timeclock.manage')) throw new HuvelaError('no_permission');
  const rows = await ctx.tx.select().from(timeclockPunchPolicy)
    .where(eq(timeclockPunchPolicy.organizationId, ctx.organization.id))
    .orderBy(desc(timeclockPunchPolicy.version));
  const latest = new Map<Id, PolicyRow>();
  for (const row of rows) if (!latest.has(row.establishmentId)) latest.set(row.establishmentId, row);
  return { items: [...latest.values()].map(viewOf) };
});
