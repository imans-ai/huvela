/**
 * Capture Evidence (ADR 0045): what a punch keeps of the place, the photo and the request's
 * address, and who may see it.
 *
 * - `captureForPunch(ctx, { policy, position, ... })` (internal to the area, before the journal
 *   append): applies the policy. Under `off` nothing is read; under `zone_only` only the zone result
 *   survives and the coordinates are discarded; under `coordinates` the position and the IP address
 *   are kept for a separate `protected` row, and the punch's hash covers only their commitment.
 * - `storeEvidence(ctx, ...)` (internal, after the append): writes that row.
 * - `captureEvidence(ctx, { journalId, reason? })`: the worker reads their own (logged); a holder of
 *   `huvela.protected.read` reads anyone's in scope with a stated reason (logged). A manager never
 *   reads it: the reporting-line rule does not carry `protected`.
 */
import { and, eq } from 'drizzle-orm';
import { readWithAccess } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { randomSalt, sha256Hex } from '../journal/hash';
import { type PlaceOutcome, type Position, commitmentText, disposeOn, placeOutcome } from './domain/policy';
import type { PunchPolicyView } from './policies';
import { timeclockCaptureEvidence } from './schema';
import { evaluateZones } from './zones';

/** What the capture step decided, before the punch is journalled. */
export interface CaptureDecision {
  readonly place: PlaceOutcome;
  readonly distanceBand: string | null;
  /** The evidence to store after the append, or `null` when nothing is kept. */
  readonly evidence: { readonly salt: string; readonly commitment: string; readonly position: Position | null; readonly ipAddress: string | null } | null;
}

/** Applies the Establishment's Punch Policy to what the device sent. Never refuses. */
export function captureForPunch(ctx: CommandContext, input: { policy: PunchPolicyView; position: Position | null }): CaptureDecision {
  const zone = input.policy.location === 'off' || input.position === null
    ? null
    : evaluateZones(input.policy.zones, input.position);
  const place = placeOutcome(input.policy.location, input.policy.location === 'off' ? null : input.position, zone?.zone ?? null);
  const distanceBand = zone?.distanceBand ?? null;
  if (place.keepCoordinates === null) return { place, distanceBand, evidence: null };
  const salt = randomSalt();
  const ipAddress = ctx.origin.address;
  const commitment = sha256Hex(commitmentText({ salt, position: place.keepCoordinates, photoDocumentId: null, ipAddress }));
  return { place, distanceBand, evidence: { salt, commitment, position: place.keepCoordinates, ipAddress } };
}

/** Writes the Capture Evidence row of a journalled punch. */
export async function storeEvidence(ctx: CommandContext, input: {
  decision: CaptureDecision;
  journalId: Id;
  personId: Id;
  relationshipId: Id;
  legalEntityId: Id;
  punchDate: LocalDate;
  retentionMonths: number;
}): Promise<void> {
  const evidence = input.decision.evidence;
  if (evidence === null) return;
  await ctx.tx.insert(timeclockCaptureEvidence).values({
    organizationId: ctx.organization.id,
    journalId: input.journalId,
    personId: input.personId,
    relationshipId: input.relationshipId,
    legalEntityId: input.legalEntityId,
    latitude: evidence.position === null ? null : String(evidence.position.latitude),
    longitude: evidence.position === null ? null : String(evidence.position.longitude),
    accuracyMeters: evidence.position?.accuracy === null || evidence.position?.accuracy === undefined ? null : Math.round(evidence.position.accuracy),
    photoDocumentId: null,
    ipAddress: evidence.ipAddress,
    salt: evidence.salt,
    commitment: evidence.commitment,
    disposeOn: disposeOn(input.punchDate, input.retentionMonths),
  });
}

export interface CaptureEvidenceView {
  readonly journalId: Id;
  readonly latitude: string | null;
  readonly longitude: string | null;
  readonly accuracyMeters: number | null;
  readonly ipAddress: string | null;
  readonly hasPhoto: boolean;
  readonly disposeOn: LocalDate | null;
  /** Fields the reader's rule did not let through. */
  readonly hidden: readonly string[];
}

/**
 * The Capture Evidence of one punch, logged. `mine: true` reads only the reader's own (the self
 * rule); otherwise `huvela.protected.read` with a reason.
 */
export const captureEvidence = defineQuery('timeclock.captureEvidence', async (ctx, input: { journalId: Id; mine?: boolean; reason?: string }): Promise<CaptureEvidenceView> => {
  const mine = input.mine === true;
  const rows = await readWithAccess(ctx, {
    capability: mine ? 'huvela.self.use' : 'huvela.protected.read',
    subjectKind: 'timeclock_capture_evidence',
    subject: { person: timeclockCaptureEvidence.personId, relationship: timeclockCaptureEvidence.relationshipId, legalEntity: timeclockCaptureEvidence.legalEntityId },
    tables: timeclockCaptureEvidence,
    selfOnly: mine,
    requireReason: !mine,
    reason: input.reason ?? null,
    query: ({ where, select }) => ctx.tx.select({
      id: timeclockCaptureEvidence.id,
      journalId: timeclockCaptureEvidence.journalId,
      latitude: timeclockCaptureEvidence.latitude,
      longitude: timeclockCaptureEvidence.longitude,
      accuracyMeters: timeclockCaptureEvidence.accuracyMeters,
      ipAddress: timeclockCaptureEvidence.ipAddress,
      photoDocumentId: timeclockCaptureEvidence.photoDocumentId,
      disposeOn: timeclockCaptureEvidence.disposeOn,
      ...select,
    }).from(timeclockCaptureEvidence)
      .where(and(eq(timeclockCaptureEvidence.organizationId, ctx.organization.id), eq(timeclockCaptureEvidence.journalId, input.journalId), where)),
  });
  const row = rows[0];
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'timeclock_capture_evidence' }, message: 'timeclock: no Capture Evidence for this punch' });
  return {
    journalId: input.journalId,
    latitude: row.latitude ?? null,
    longitude: row.longitude ?? null,
    accuracyMeters: row.accuracyMeters ?? null,
    ipAddress: row.ipAddress ?? null,
    hasPhoto: (row.photoDocumentId ?? null) !== null,
    disposeOn: row.disposeOn ?? null,
    hidden: row.accessHidden,
  };
});
