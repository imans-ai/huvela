/**
 * The group's due work (ADR 0012). The scheduler names kinds without underscores, so the log's
 * `people.designation_evidence_due` is `people.designationEvidenceDue`.
 *
 * Due on the day a Designation's evidence is due; when it runs and the Designation is still active
 * with the same due date, the fact is recorded (the HR worklist and the Dependants tab show it).
 * The same condition is computed at read time (`evidenceStatus`), so a stalled tick still shows it.
 * The handler re-reads state and is idempotent.
 */
import { z } from 'zod';
import { recordAuditEvent } from '../../../../kernel/audit';
import type { CommandContext } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { type DueWork, cancel, defineWorkKind, schedule } from '../../../../kernel/scheduler';
import { LocalDate, TimeZone } from '../../../../kernel/time';
import { designationKind } from './kinds';
import { type DesignationRow, findDesignation } from './rows';

export const designationEvidenceDueWork = defineWorkKind('people.designationEvidenceDue', z.object({ designationId: Id.schema, dueOn: LocalDate.schema }));

const evidenceKey = (designationId: Id) => `designation-evidence:${designationId}`;

/** Schedules (or moves) the evidence check of an active Designation; with nothing owed, cancels it. */
export async function watchEvidence(ctx: CommandContext, row: Pick<DesignationRow, 'id' | 'state' | 'evidenceDueOn'>): Promise<void> {
  if (row.state !== 'active' || row.evidenceDueOn === null) {
    await cancel(ctx, designationEvidenceDueWork, { key: evidenceKey(row.id) });
    return;
  }
  await schedule(ctx, designationEvidenceDueWork, {
    subject: { kind: designationKind, id: row.id },
    key: evidenceKey(row.id),
    due: { date: row.evidenceDueOn, timeZone: TimeZone.utc },
    payload: { designationId: row.id, dueOn: row.evidenceDueOn },
  });
}

export async function onEvidenceDue(ctx: CommandContext, work: DueWork<{ designationId: Id; dueOn: LocalDate }>): Promise<void> {
  const row = await findDesignation(ctx, work.payload.designationId).catch(() => null);
  if (!row || row.state !== 'active' || row.evidenceDueOn !== work.payload.dueOn) return;
  await recordAuditEvent(ctx, {
    action: 'people.designation.evidence_due',
    subject: { kind: designationKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId },
  });
}
