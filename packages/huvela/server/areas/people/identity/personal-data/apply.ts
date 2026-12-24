/**
 * What applying a change means, wherever it comes from (a direct change, an HR edit, a decided
 * request): the stale-revision check, the write of the field group, the person told, and one
 * `people.personalData.applied.v1` per affected Legal Entity when the pack marks the group
 * statutory.
 */
import { eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../../kernel/audit';
import type { CommandContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { emit } from '../../../../kernel/notifications';
import { publish } from '../../../../kernel/outbox';
import { LocalDate } from '../../../../kernel/time';
import type { FieldGroup } from './domain/policy';
import type { ChangeKind } from './domain/requests';
import { refuse } from './errors';
import { personalDataApplied } from './events';
import { changeRequestKind } from './kinds';
import { personalDataChangedType } from './notices';
import { peopleChangeRequest } from './schema';
import { servingOf } from './serving';
import { revisionOf, writeGroup } from './stores';
import { parseValues } from './values';

export type ChangeRequestRow = typeof peopleChangeRequest.$inferSelect;

/** Refuses a change made against a revision that is no longer the field group's. */
export async function expectRevision(ctx: CommandContext, personId: Id, group: FieldGroup, expected: string): Promise<void> {
  const current = await revisionOf(ctx, personId, group);
  if (current !== expected) throw refuse('version_conflict', 'stale_revision', ['expectedRevision'], {});
}

/** The audit subject of a request. */
export const requestSubject = (row: Pick<ChangeRequestRow, 'id' | 'personId' | 'relationshipId' | 'legalEntityId'>) => ({
  kind: changeRequestKind,
  id: row.id,
  personId: row.personId,
  ...(row.relationshipId ? { employmentRelationshipId: row.relationshipId } : {}),
  ...(row.legalEntityId ? { legalEntityId: row.legalEntityId } : {}),
});

/**
 * Writes the change a request row holds and marks it applied: its group's values, kind and
 * effective date, against its expected revision. The caller authorized it and checked the state.
 */
export async function applyRequest(ctx: CommandContext, row: ChangeRequestRow, input: { kind?: ChangeKind; reason: string; notify?: boolean }): Promise<ChangeRequestRow> {
  await expectRevision(ctx, row.personId, row.fieldGroup, row.expectedRevision);
  const kind = input.kind ?? row.kind;
  const serving = await servingOf(ctx, row.personId, LocalDate.parse(row.effectiveDate));
  await writeGroup(ctx, {
    personId: row.personId,
    group: row.fieldGroup,
    values: parseValues(row.fieldGroup, row.proposedIdentity ?? row.proposedDirectory ?? {}),
    kind,
    effectiveDate: row.effectiveDate,
    reason: input.reason,
    evidence: row.evidence,
    packs: serving.identities,
  });
  const now = ctx.clock.now();
  const [applied] = await ctx.tx.update(peopleChangeRequest)
    .set({ state: 'applied', kind, appliedAt: now, version: row.version + 1 })
    .where(eq(peopleChangeRequest.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'people.change_request.applied',
    subject: requestSubject(row),
    reason: input.reason,
    changes: [{ table: peopleChangeRequest, id: row.id, fields: [{ column: peopleChangeRequest.state, from: row.state, to: 'applied' }, { column: peopleChangeRequest.kind, from: row.kind, to: kind }] }],
  });
  if (input.notify !== false) {
    await emit(ctx, {
      type: personalDataChangedType,
      recipients: [{ personId: row.personId }],
      subject: { kind: changeRequestKind, id: row.id, personId: row.personId },
      key: `people.personal_data_changed:${row.id}`,
    });
  }
  for (const legalEntityId of serving.statutory(row.fieldGroup)) {
    await publish(ctx, personalDataApplied, {
      subject: { kind: changeRequestKind, id: row.id },
      data: { personId: row.personId, legalEntityId, fieldGroup: row.fieldGroup, kind, effectiveDate: row.effectiveDate, changeRequestId: row.id },
    });
  }
  return applied!;
}
