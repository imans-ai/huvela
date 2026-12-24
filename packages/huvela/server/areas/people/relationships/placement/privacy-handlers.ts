/**
 * The group's share of the personnel record: its four Timelines are part of the relationship core's
 * `people.personnel_record` activity, whose export and erase handlers call these. Export returns
 * every row of a relationship, superseded ones too; erase deletes the rows of one Legal Entity's
 * relationships (inside the privacy module's disposal path), before the core deletes the Movements
 * they point at.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { ErasureScope } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { peopleRelationship } from '../core/schema';
import { peopleAssignment, peopleCostAllocation, peopleReportingLine, peopleWorkSetting } from './schema';

export const PLACEMENT_TABLES = [peopleWorkSetting, peopleAssignment, peopleCostAllocation, peopleReportingLine] as const;

const without = (row: object, keys: readonly string[]) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));

export interface PlacementRecord {
  readonly workSetting: readonly Record<string, unknown>[];
  readonly assignment: readonly Record<string, unknown>[];
  readonly costAllocation: readonly Record<string, unknown>[];
  readonly reportingLine: readonly Record<string, unknown>[];
}

/** The rows of the four groups of each relationship, oldest recording first. */
export async function exportPlacement(ctx: OperationContext, relationshipIds: readonly Id[]): Promise<Map<Id, PlacementRecord>> {
  const out = new Map<Id, PlacementRecord>();
  if (relationshipIds.length === 0) return out;
  const of = ctx.organization.id;
  const ids = [...relationshipIds];
  const work = await ctx.tx.select().from(peopleWorkSetting).where(and(eq(peopleWorkSetting.organizationId, of), inArray(peopleWorkSetting.subjectId, ids))).orderBy(asc(peopleWorkSetting.recordedAt));
  const assignment = await ctx.tx.select().from(peopleAssignment).where(and(eq(peopleAssignment.organizationId, of), inArray(peopleAssignment.subjectId, ids))).orderBy(asc(peopleAssignment.recordedAt));
  const allocation = await ctx.tx.select().from(peopleCostAllocation).where(and(eq(peopleCostAllocation.organizationId, of), inArray(peopleCostAllocation.subjectId, ids))).orderBy(asc(peopleCostAllocation.recordedAt));
  const line = await ctx.tx.select().from(peopleReportingLine).where(and(eq(peopleReportingLine.organizationId, of), inArray(peopleReportingLine.subjectId, ids))).orderBy(asc(peopleReportingLine.recordedAt));
  const clean = (row: object) => without(row, ['organizationId', 'recordedBy']);
  for (const id of ids) {
    out.set(id, {
      workSetting: work.filter(row => row.subjectId === id).map(clean),
      assignment: assignment.filter(row => row.subjectId === id).map(clean),
      costAllocation: allocation.filter(row => row.subjectId === id).map(clean),
      reportingLine: line.filter(row => row.subjectId === id).map(clean),
    });
  }
  return out;
}

/** Deletes the four groups' rows of the Person's relationships with one Legal Entity. */
export async function erasePlacement(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const rows = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.personId, personId), eq(peopleRelationship.legalEntityId, scope.legalEntityId)));
  const ids = rows.map(row => row.id);
  if (ids.length === 0) return;
  const of = ctx.organization.id;
  await ctx.tx.delete(peopleWorkSetting).where(and(eq(peopleWorkSetting.organizationId, of), inArray(peopleWorkSetting.subjectId, ids)));
  await ctx.tx.delete(peopleAssignment).where(and(eq(peopleAssignment.organizationId, of), inArray(peopleAssignment.subjectId, ids)));
  await ctx.tx.delete(peopleCostAllocation).where(and(eq(peopleCostAllocation.organizationId, of), inArray(peopleCostAllocation.subjectId, ids)));
  await ctx.tx.delete(peopleReportingLine).where(and(eq(peopleReportingLine.organizationId, of), inArray(peopleReportingLine.subjectId, ids)));
}
