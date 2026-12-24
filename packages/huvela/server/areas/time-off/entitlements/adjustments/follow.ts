/**
 * The ledger follows the absence (ADR 0031): whatever changed an absence (an interruption, a
 * shortening or an extension, a Correction, a cancellation, a termination, an amendment), its
 * consumption is brought back in step with its believed segments.
 *
 * - A segment that is no longer believed (superseded by a changed stretch, removed, or its absence
 *   cancelled, dismissed or kept as evidence only) returns what it consumed to its original lots
 *   with `reversal` entries. A lot already past its expiry keeps the reversal, and the quantity waits
 *   for HR's `restoreExpired`.
 * - A believed segment with nothing consumed draws on the lot its predecessor drew on (a shortened
 *   or extended stretch of an absence that consumed), or, for an absence HR recorded directly or a
 *   Collective Absence wrote, on the type's lots by deadline. Recording what happened is never
 *   blocked: the quantity may go negative on that lot and shows on the balance. An absence whose
 *   writer posts its own consumption (an approved request, a vacation programming) is left to it,
 *   and a type with no lot draws on nothing.
 *
 * Run from every absence event (composition), and directly by commands that need the ledger in
 * step inside their own transaction. Idempotent: consumption is keyed by segment and lot, a
 * reversal by the entry it reverses, so a replay posts nothing.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../../kernel/audit';
import type { CommandContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { publish } from '../../../../kernel/outbox';
import type { LocalDate } from '../../../../kernel/time';
import { LIVE_STATES, type SegmentRow, findAbsence, segmentHistoryOf, segmentsOf } from '../../absences/rows';
import { allocate } from '../domain/ledger';
import { Quantity } from '../domain/quantity';
import { entitlementChanged } from '../events';
import { lotKind } from '../kinds';
import { type LotRow, appendEntry, lockLots, lotsWithEntries } from '../lots';
import { reverse } from '../reservations';
import { timeOffLedgerEntry } from '../schema';

/** The copy key the reaction's reversals name as their reason. */
export const FOLLOW_REASON = 'huvela.time_off_changes.reasons.absence_changed';

/** Far beyond any balance: following reality is never refused for a shortfall. */
const NO_LIMIT = Quantity.of(100_000);

const quantityOf = (segment: SegmentRow): Quantity => (segment.quantity !== null && Quantity.is(segment.quantity) ? Quantity.parse(segment.quantity) : Quantity.zero);

async function post(ctx: CommandContext, input: { lot: LotRow; segment: SegmentRow; quantity: Quantity; requestId: Id | null; on: LocalDate }): Promise<void> {
  const entry = await appendEntry(ctx, {
    lot: input.lot,
    kind: 'consumption',
    quantity: Quantity.negate(input.quantity),
    effectiveOn: input.on,
    absenceId: input.segment.absenceId,
    absenceSegmentId: input.segment.id,
    requestId: input.requestId,
    idempotencyKey: `consumption:${input.segment.id}:${input.lot.id}`,
  });
  if (!entry) return;
  const lot = input.lot;
  await recordAuditEvent(ctx, {
    action: 'time-off.ledger.consumed',
    subject: { kind: lotKind, id: lot.id, personId: lot.personId, legalEntityId: lot.legalEntityId, employmentRelationshipId: lot.relationshipId },
    changes: [{ table: timeOffLedgerEntry, id: entry.id, fields: [timeOffLedgerEntry.kind, timeOffLedgerEntry.quantity, timeOffLedgerEntry.effectiveOn] }],
  });
  await publish(ctx, entitlementChanged, {
    subject: { kind: lotKind, id: lot.id },
    legalEntityId: lot.legalEntityId,
    data: { relationshipId: lot.relationshipId, legalEntityId: lot.legalEntityId, lotId: lot.id, change: 'posted', effectiveOn: input.on },
  });
}

/** Brings one absence's consumption in step with its believed segments. */
export async function followAbsence(ctx: CommandContext, input: { absenceId: Id; reason: string }): Promise<void> {
  const absence = await findAbsence(ctx, input.absenceId);
  const history = await segmentHistoryOf(ctx, absence.id);
  if (history.length === 0) return;
  await lockLots(ctx, absence.relationshipId);
  const live = LIVE_STATES.includes(absence.state) && !absence.evidenceOnly;
  const believed = live ? await segmentsOf(ctx, [absence.id]) : [];
  const believedIds = new Set<Id>(believed.map(segment => segment.id));

  const entries = await ctx.tx.select().from(timeOffLedgerEntry)
    .where(and(
      eq(timeOffLedgerEntry.organizationId, ctx.organization.id),
      eq(timeOffLedgerEntry.absenceId, absence.id),
      inArray(timeOffLedgerEntry.kind, ['consumption', 'reversal']),
    ));
  const net = new Map<Id, Quantity>();
  const drawnFrom = new Map<Id, Id>();
  let lastLot: Id | null = null;
  for (const entry of entries) {
    if (!entry.absenceSegmentId) continue;
    net.set(entry.absenceSegmentId, Quantity.plus(net.get(entry.absenceSegmentId) ?? Quantity.zero, entry.quantity));
    if (entry.kind === 'consumption') {
      drawnFrom.set(entry.absenceSegmentId, entry.lotId);
      lastLot = entry.lotId;
    }
  }

  const stale = history.filter(segment => !believedIds.has(segment.id) && Quantity.isNegative(net.get(segment.id) ?? Quantity.zero)).map(segment => segment.id);
  await reverse(ctx, { relationshipId: absence.relationshipId, segmentIds: stale, reason: input.reason });

  const byId = new Map(history.map(segment => [segment.id, segment]));
  /** The lot the nearest predecessor of a segment drew on, following `supersedes`. */
  const inherited = (segment: SegmentRow): Id | null => {
    let current: SegmentRow | undefined = segment;
    for (let step = 0; current && step < history.length; step += 1) {
      const lot = drawnFrom.get(current.id);
      if (lot) return lot;
      current = current.supersedes ? byId.get(current.supersedes) : undefined;
    }
    return null;
  };
  const missing = believed.filter(segment => !drawnFrom.has(segment.id) && segment.endsOn !== null && Quantity.isPositive(quantityOf(segment)));
  if (missing.length === 0) return;

  const { rows, facts } = await lotsWithEntries(ctx, { relationshipId: absence.relationshipId, absenceTypeCodes: [absence.typeCode] });
  if (rows.length === 0) return;
  const requestId = absence.origin === 'request' ? absence.originRef : null;
  for (const segment of missing) {
    const quantity = quantityOf(segment);
    const lotId = inherited(segment) ?? lastLot;
    const lot = lotId ? rows.find(row => row.id === lotId) : undefined;
    if (lot) {
      await post(ctx, { lot, segment, quantity, requestId, on: segment.startsOn });
      continue;
    }
    // Nothing drawn yet: only an absence HR recorded directly, or a Collective Absence wrote, draws now; other writers post their own.
    if (absence.origin !== 'hr' && absence.origin !== 'collective') continue;
    const allocation = allocate(facts, quantity, { on: segment.startsOn, negativeLimit: NO_LIMIT });
    if (allocation.state === 'shortfall') continue;
    for (const draw of allocation.draws) {
      const target = rows.find(row => row.id === draw.lotId);
      if (target) await post(ctx, { lot: target, segment, quantity: draw.quantity, requestId, on: segment.startsOn });
    }
  }
}
