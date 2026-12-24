/**
 * The effect of a decided Time Off Request, run by the approvals kernel inside the deciding
 * transaction (`onResolved`). A throw rolls the decision back, so the facts and the decision commit
 * together.
 *
 * - `approved`: the periods are checked again (collisions; the balance is already held), the
 *   Absences are written at once (future-dated) through the absence core's area write path, which
 *   keeps the past-period guard (a request reaching into a locked period is refused with
 *   `locked_period` and goes to HR), the reservations become consumption on the segments written,
 *   and the request is `approved` with fulfilment `done`.
 * - `rejected`: final; the reservation is released.
 * - `returned`: waits for a new revision; the reservation is released until it is sent again.
 * - `withdrawn`, `expired`, `cancelled`: the request is `withdrawn` (the case closed undecided),
 *   unless the area already moved it (its own withdrawal cancels the case).
 *
 * An outcome about an older revision, or about a request no longer pending, changes nothing.
 */
import { and, eq } from 'drizzle-orm';
import type { Resolution } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { record as recordAbsences } from '../entitlements/absence-core';
import { reserveCompensatory } from '../absences/handoffs/compensatory';
import { resolveAbsenceType } from '../types';
import { Quantity } from '../entitlements/domain/quantity';
import { consume, release } from '../entitlements/reservations';
import { checkCollisions, firstDay, lastDay, loadRequest, periodOf } from './common';
import { outcomeApplies } from './domain/lifecycle';
import { requestResolved } from './events';
import { requestKind } from './kinds';
import { notifyDecided } from './notices';
import { timeOffRequest } from './schema';

export async function applyResolution(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const { row, periods } = await loadRequest(ctx, resolution.subject.id as Id, { lock: true });
  if (!outcomeApplies(row.state, row.revision, resolution.revision)) return;
  const about = { requestId: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId };
  const startsOn = firstDay(periods);
  const endsOn = lastDay(periods);
  const where = and(eq(timeOffRequest.organizationId, ctx.organization.id), eq(timeOffRequest.id, row.id));
  const subject = { kind: requestKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId };

  if (resolution.state === 'approved') {
    await checkCollisions(ctx, row.relationshipId, periods.map(periodOf), row.id);
    const written = await recordAbsences(ctx, {
      relationshipId: row.relationshipId,
      typeCode: row.absenceTypeCode,
      periods: periods.map(period => ({ startsOn: period.startsOn, endsOn: period.endsOn, dayPart: period.dayPart, startTime: period.startTime, endTime: period.endTime })),
      state: 'confirmed',
      origin: 'request',
      originRef: row.id,
      note: row.note,
    });
    const type = await resolveAbsenceType(ctx, { code: row.absenceTypeCode, legalEntityId: row.legalEntityId, on: startsOn });
    for (const [index, absence] of written.absences.entries()) {
      const period = periods[index];
      if (type.attributes.category === 'compensatory' && period) {
        await reserveCompensatory(ctx, { relationshipId: row.relationshipId, absenceId: absence.absenceId, period: periodOf(period) });
        continue;
      }
      await consume(ctx, {
        relationshipId: row.relationshipId,
        absenceTypeCode: row.absenceTypeCode,
        absenceId: absence.absenceId,
        requestId: row.id,
        segments: absence.segments.map(segment => ({ id: segment.id, startsOn: segment.startsOn, quantity: Quantity.is(segment.quantity) ? Quantity.parse(segment.quantity) : Quantity.zero })),
      });
    }
    await ctx.tx.update(timeOffRequest)
      .set({ state: 'approved', fulfilment: 'done', resolvedAt: ctx.clock.now(), absenceIds: [...written.absenceIds], segmentIds: written.segments.map(segment => segment.id), version: row.version + 1 })
      .where(where);
    await recordAuditEvent(ctx, { action: 'time-off.request.approved', subject, changes: [{ table: timeOffRequest, id: row.id, fields: [timeOffRequest.state, timeOffRequest.absenceIds] }] });
    await notifyDecided(ctx, about, { outcome: 'approved', startsOn, endsOn, revision: row.revision });
    await publish(ctx, requestResolved, {
      subject: { kind: requestKind, id: row.id },
      legalEntityId: row.legalEntityId,
      data: { requestId: row.id, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, startsOn, endsOn, outcome: 'approved', absenceIds: [...written.absenceIds] },
    });
    return;
  }

  await release(ctx, { requestId: row.id, silent: true });
  const next = resolution.state === 'rejected' ? 'rejected' : resolution.state === 'returned' ? 'returned' : 'withdrawn';
  await ctx.tx.update(timeOffRequest)
    .set({
      state: next,
      ...(next === 'returned' ? {} : { resolvedAt: ctx.clock.now() }),
      ...(next === 'withdrawn' ? { endReason: `huvela.time_off_requests.end_reasons.${resolution.state}` } : {}),
      version: row.version + 1,
    })
    .where(where);
  await recordAuditEvent(ctx, { action: `time-off.request.${next}`, subject, changes: [{ table: timeOffRequest, id: row.id, fields: [timeOffRequest.state] }] });
  if (next === 'rejected' || next === 'returned') await notifyDecided(ctx, about, { outcome: next, startsOn, endsOn, revision: row.revision });
  await publish(ctx, requestResolved, {
    subject: { kind: requestKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { requestId: row.id, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, startsOn, endsOn, outcome: next, absenceIds: [] },
  });
}
