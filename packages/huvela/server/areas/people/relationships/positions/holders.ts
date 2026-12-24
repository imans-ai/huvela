/**
 * The people answer to `org.positionHolders` (ADR 0017): the Assignments that reference Positions,
 * which `org` reads to derive "filled", check capacity, backfill and move holders, without ever
 * importing `people`.
 *
 * - `holdings`: the believed Assignment rows of confirmed relationships that reference the
 *   Positions over an interval, each cut at the relationship's end, with the holder's full-time
 *   equivalent from the contract terms on the row's first day (`'1'` when none is stated).
 * - `unlinked`: the Assignment rows in force on or after the switch day that reference no Position,
 *   with the Establishment of the work setting on their first day.
 * - `link`: the backfill's link step. Each row is corrected from the switch day to its end with the
 *   same values plus the Position, carrying the origin of the row it corrects (its Movement or
 *   Import Run): no new fact and no Movement, and the past before the switch day is untouched.
 * - `realign`: one applied Movement per holder (`job_change`, or `transfer` when only the unit
 *   moves; reason class `reorganization`) through the Movement core, so the holder's Assignment
 *   mirrors the Position's new unit and Job. Each write is authorized by the access kernel.
 */
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { PositionHolders, PositionHolding, UnlinkedAssignment } from '../../../org';
import { authorize } from '../../../../kernel/access';
import { HuvelaError } from '../../../../kernel/errors';
import type { CommandContext, OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { getLegalEntity } from '../../../../kernel/structure';
import { LocalDate } from '../../../../kernel/time';
import { applyNow } from '../../movements/engine/apply';
import { type MovementSubject, insertMovement, validateMovement } from '../core/movements';
import { peopleRelationship } from '../core/schema';
import { peopleAssignment } from '../placement/schema';
import { assignmentTimeline, workSettingTimeline } from '../placement/timelines';
import { fteOn } from './check';

const KEY = 'huvela.people.relationships_positions';

/** The Assignment fact group's code (`ASSIGNMENT_GROUP` of the placement group, which imports this group's check). */
const ASSIGNMENT_GROUP = 'assignment';

/** The reason the backfill's corrections carry. */
const LINK_REASON = 'Position management switched on';

function refuse(rule: string, params: Record<string, string> = {}): HuvelaError {
  return new HuvelaError('domain_rule_violated', { i18nKey: `${KEY}.errors.${rule}`, params, message: `people: ${rule}`, details: { rule } });
}

/** The first day a row no longer holds: its end, cut at the day after the relationship's last day. */
function untilOf(validTo: LocalDate | null, relationshipEnd: LocalDate | null): LocalDate | null {
  const end = relationshipEnd === null ? null : LocalDate.addDays(relationshipEnd, 1);
  if (validTo === null) return end;
  return end === null ? validTo : LocalDate.min(validTo, end);
}

const believed = () => and(isNull(peopleAssignment.supersededAt), eq(peopleRelationship.recordState, 'confirmed'));

const joined = (ctx: OperationContext) => ctx.tx.select({
  relationshipId: peopleAssignment.subjectId,
  from: peopleAssignment.validFrom,
  to: peopleAssignment.validTo,
  unitId: peopleAssignment.unitId,
  jobId: peopleAssignment.jobId,
  positionId: peopleAssignment.positionId,
  legalEntityId: peopleRelationship.legalEntityId,
  relationshipEnd: peopleRelationship.endDate,
}).from(peopleAssignment)
  .innerJoin(peopleRelationship, and(eq(peopleRelationship.organizationId, peopleAssignment.organizationId), eq(peopleRelationship.id, peopleAssignment.subjectId)));

async function holdings(ctx: OperationContext, input: { positionIds: readonly Id[]; from: LocalDate; until?: LocalDate | null }): Promise<PositionHolding[]> {
  if (input.positionIds.length === 0) return [];
  const until = input.until ?? null;
  const rows = await joined(ctx).where(and(
    eq(peopleAssignment.organizationId, ctx.organization.id),
    believed(),
    inArray(peopleAssignment.positionId, [...input.positionIds]),
    or(isNull(peopleAssignment.validTo), sql`${peopleAssignment.validTo} > ${input.from}`),
    ...(until === null ? [] : [sql`${peopleAssignment.validFrom} < ${until}`]),
  ));
  const found: PositionHolding[] = [];
  for (const row of rows) {
    const rowUntil = untilOf(row.to, row.relationshipEnd);
    if (row.positionId === null || (rowUntil !== null && rowUntil <= row.from)) continue;
    if (rowUntil !== null && rowUntil <= input.from) continue;
    found.push({
      positionId: row.positionId,
      relationshipId: row.relationshipId,
      legalEntityId: row.legalEntityId,
      from: row.from,
      until: rowUntil,
      fte: await fteOn(ctx, row.relationshipId, row.from),
    });
  }
  return found;
}

async function unlinked(ctx: OperationContext, input: { on: LocalDate }): Promise<UnlinkedAssignment[]> {
  const rows = await joined(ctx).where(and(
    eq(peopleAssignment.organizationId, ctx.organization.id),
    believed(),
    isNull(peopleAssignment.positionId),
    or(isNull(peopleAssignment.validTo), sql`${peopleAssignment.validTo} > ${input.on}`),
    or(isNull(peopleRelationship.endDate), sql`${peopleRelationship.endDate} >= ${input.on}`),
  ));
  const found: UnlinkedAssignment[] = [];
  for (const row of rows) {
    const from = LocalDate.max(row.from, input.on);
    const until = untilOf(row.to, row.relationshipEnd);
    if (until !== null && until <= from) continue;
    const setting = await workSettingTimeline.at(ctx, { subjectId: row.relationshipId, date: from });
    found.push({
      relationshipId: row.relationshipId,
      legalEntityId: row.legalEntityId,
      from,
      until,
      unitId: row.unitId,
      jobId: row.jobId,
      establishmentId: setting.state === 'known' ? setting.value.establishmentId : null,
      fte: await fteOn(ctx, row.relationshipId, from),
    });
  }
  return found.sort((a, b) => (a.relationshipId === b.relationshipId ? (a.from < b.from ? -1 : 1) : a.relationshipId < b.relationshipId ? -1 : 1));
}

async function link(ctx: CommandContext, input: { on: LocalDate; links: readonly { relationshipId: Id; from: LocalDate; positionId: Id }[] }): Promise<number> {
  let linked = 0;
  for (const item of input.links) {
    const [row] = await ctx.tx.select().from(peopleAssignment).where(and(
      eq(peopleAssignment.organizationId, ctx.organization.id),
      eq(peopleAssignment.subjectId, item.relationshipId),
      isNull(peopleAssignment.supersededAt),
      sql`${peopleAssignment.validFrom} <= ${item.from}`,
      or(isNull(peopleAssignment.validTo), sql`${peopleAssignment.validTo} > ${item.from}`),
    )).limit(1);
    if (!row) continue;
    if (row.positionId === item.positionId) {
      linked += 1;
      continue;
    }
    if (row.positionId !== null) throw refuse('assignment_already_linked');
    const origin = row.movementId ? { movementId: row.movementId } : row.importRunId ? { importRunId: row.importRunId } : null;
    if (origin === null) throw refuse('assignment_without_origin');
    await assignmentTimeline.correct(ctx, {
      subjectId: item.relationshipId,
      from: item.from,
      to: row.validTo,
      value: { unitId: row.unitId, jobId: row.jobId, functionJobId: row.functionJobId, positionId: item.positionId },
      reason: LINK_REASON,
      origin,
    });
    linked += 1;
  }
  return linked;
}

async function subjectOf(ctx: OperationContext, relationshipId: Id): Promise<MovementSubject> {
  const [row] = await ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId, legalEntityId: peopleRelationship.legalEntityId, kind: peopleRelationship.kind })
    .from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, relationshipId)))
    .limit(1);
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'employment_relationship' }, message: 'people: no employment_relationship' });
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  return { id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, country: entity.country, kind: row.kind };
}

async function realign(ctx: CommandContext, input: { positionId: Id; effectiveDate: LocalDate; unitId: Id; jobId: Id; relationshipIds: readonly Id[] }): Promise<{ relationshipId: Id; movementId: Id }[]> {
  const written: { relationshipId: Id; movementId: Id }[] = [];
  for (const relationshipId of input.relationshipIds) {
    const subject = await subjectOf(ctx, relationshipId);
    await authorize(ctx, {
      capability: 'huvela.people.manage',
      subject: { personId: subject.personId, relationshipId: subject.id, legalEntityId: subject.legalEntityId },
      classes: ['directory', 'employment'],
    });
    const current = await assignmentTimeline.at(ctx, { subjectId: relationshipId, date: input.effectiveDate });
    const functionJobId = current.state === 'known' && current.value.functionJobId !== input.jobId ? current.value.functionJobId : null;
    const type = current.state === 'known' && current.value.jobId === input.jobId ? 'transfer' : 'job_change';
    const validated = await validateMovement(ctx, {
      subject,
      type,
      effectiveDate: input.effectiveDate,
      proposed: { [ASSIGNMENT_GROUP]: { unitId: input.unitId, jobId: input.jobId, functionJobId, positionId: input.positionId } },
    });
    const error = validated.findings.find(finding => finding.severity === 'error');
    if (error) throw refuse('holder_movement_refused', { group: error.group, reason: error.labelKey });
    const movement = await insertMovement(ctx, { subject, type, reasonCode: 'reorganization', effectiveDate: input.effectiveDate, validated });
    await applyNow(ctx, movement);
    written.push({ relationshipId, movementId: movement.id });
  }
  return written;
}

/** The answer registered with `registerPositionHolders`. */
export const positionHoldersAnswer: PositionHolders = { holdings, unlinked, link, realign };
