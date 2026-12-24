/**
 * Issuing a hand-off revision: called by `closeSheets` for each period it closed sheets of, in the
 * same transaction. The revision lists every current closed sheet version of the period and holds
 * their Time Quantities (immutable), computed from what each version froze and the Carried
 * Differences it carries. Earlier revisions are kept; `handoffDiff` compares two.
 */
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import { worktimeCarriedDifference, worktimeTimePeriod, worktimeTimeSheet } from '../closing/schema';
import { actorId } from '../treatment/shared';
import { quantitiesOf } from './domain/quantities';
import { handoffIssued } from './events';
import { handoffKind } from './kinds';
import { worktimeHandoff, worktimeTimeQuantity } from './schema';

export async function issueHandoffRevision(ctx: CommandContext, input: { timePeriodId: Id }): Promise<Id> {
  const [period] = await ctx.tx.select().from(worktimeTimePeriod)
    .where(and(eq(worktimeTimePeriod.organizationId, ctx.organization.id), eq(worktimeTimePeriod.id, input.timePeriodId)));
  if (!period) throw new TypeError(`No Time Period ${input.timePeriodId}`);
  const sheets = await ctx.tx.select().from(worktimeTimeSheet)
    .where(and(
      eq(worktimeTimeSheet.organizationId, ctx.organization.id),
      eq(worktimeTimeSheet.periodId, period.id),
      eq(worktimeTimeSheet.isCurrent, true),
      eq(worktimeTimeSheet.state, 'closed'),
    ))
    .orderBy(asc(worktimeTimeSheet.relationshipId));
  const [last] = await ctx.tx.select({ revision: worktimeHandoff.revision }).from(worktimeHandoff)
    .where(and(eq(worktimeHandoff.organizationId, ctx.organization.id), eq(worktimeHandoff.periodId, period.id)))
    .orderBy(desc(worktimeHandoff.revision))
    .limit(1);
  const revision = (last?.revision ?? 0) + 1;
  const id = newId();
  const finalSheets = sheets.filter(sheet => sheet.final).length;
  await ctx.tx.insert(worktimeHandoff).values({
    id,
    organizationId: ctx.organization.id,
    legalEntityId: period.legalEntityId,
    periodId: period.id,
    competence: period.competence,
    payPeriodRef: period.payPeriodRef,
    revision,
    sheetIds: sheets.map(sheet => sheet.id),
    finalSheets,
    issuedAt: ctx.clock.now(),
    issuedBy: actorId(ctx),
  });
  const carried = sheets.length === 0
    ? []
    : await ctx.tx.select().from(worktimeCarriedDifference)
        .where(and(eq(worktimeCarriedDifference.organizationId, ctx.organization.id), inArray(worktimeCarriedDifference.targetSheetId, sheets.map(sheet => sheet.id))));
  const rows = sheets.flatMap(sheet => quantitiesOf({
    periodQuantities: sheet.frozen?.periodQuantities ?? {},
    dayResultIds: sheet.frozen?.dayResultIds ?? [],
    overtime: sheet.frozen?.overtime ?? [],
    bankToPay: sheet.frozen?.bank?.toPay ?? [],
    bankQuantities: sheet.frozen?.bank?.quantities ?? [],
    carried: carried.filter(item => item.targetSheetId === sheet.id).map(item => ({ originCompetence: item.originCompetence, originDay: item.originDay, quantities: item.quantities })),
  }).map(quantity => ({
    organizationId: ctx.organization.id,
    handoffId: id,
    personId: sheet.personId,
    relationshipId: sheet.relationshipId,
    legalEntityId: sheet.legalEntityId,
    sheetId: sheet.id,
    sheetVersion: sheet.sheetVersion,
    competence: period.competence,
    originCompetence: quantity.originCompetence,
    originDay: quantity.originDay === null ? null : LocalDate.parse(quantity.originDay),
    kind: quantity.kind,
    unit: quantity.unit,
    value: quantity.value,
    dimensions: quantity.dimensions,
    premiumRate: quantity.premiumRate,
    origin: quantity.origin,
    sourceResultIds: quantity.sourceResultIds,
  })));
  for (let index = 0; index < rows.length; index += 500) await ctx.tx.insert(worktimeTimeQuantity).values(rows.slice(index, index + 500));
  await recordAuditEvent(ctx, {
    action: 'worktime.handoff.issued',
    subject: { kind: handoffKind, id, legalEntityId: period.legalEntityId },
    changes: [{ table: worktimeHandoff, id, fields: [{ column: worktimeHandoff.revision, to: revision }, worktimeHandoff.sheetIds] }],
  });
  await publish(ctx, handoffIssued, {
    subject: { kind: handoffKind, id },
    legalEntityId: period.legalEntityId,
    data: { handoffId: id, legalEntityId: period.legalEntityId, periodId: period.id, competence: period.competence, revision, payPeriodRef: period.payPeriodRef, final: finalSheets > 0 },
  });
  return id;
}
