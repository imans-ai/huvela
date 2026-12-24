/**
 * The group's four Timelines (ADR 0006, ADR 0015): work setting, assignment, Cost Allocation and
 * Reporting Line. Every row requires an origin (a Movement, or an Import Run), and their
 * audit events are found by Person, relationship and Legal Entity.
 */
import { and, eq } from 'drizzle-orm';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { type SubjectAnchors, defineTimeline } from '../../../../kernel/timeline';
import { relationshipKind } from '../core/kinds';
import { peopleRelationship } from '../core/schema';
import { peopleAssignment, peopleCostAllocation, peopleReportingLine, peopleWorkSetting } from './schema';

async function anchors(ctx: OperationContext, relationshipId: Id): Promise<SubjectAnchors> {
  const [row] = await ctx.tx.select({ personId: peopleRelationship.personId, legalEntityId: peopleRelationship.legalEntityId })
    .from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, relationshipId)))
    .limit(1);
  return { employmentRelationshipId: relationshipId, ...(row ? { personId: row.personId, legalEntityId: row.legalEntityId } : {}) };
}

/** Where the relationship works. Audit actions `people.work_setting.changed` and `.corrected`. */
export const workSettingTimeline = defineTimeline({
  name: 'people.work_setting',
  table: peopleWorkSetting,
  subject: relationshipKind,
  originRequired: true,
  anchors,
});

/** Unit, Job, Function and Position. Audit actions `people.assignment.changed` and `.corrected`. */
export const assignmentTimeline = defineTimeline({
  name: 'people.assignment',
  table: peopleAssignment,
  subject: relationshipKind,
  originRequired: true,
  anchors,
});

/** The Cost Centres and their shares. Audit actions `people.cost_allocation.changed` and `.corrected`. */
export const costAllocationTimeline = defineTimeline({
  name: 'people.cost_allocation',
  table: peopleCostAllocation,
  subject: relationshipKind,
  originRequired: true,
  anchors,
});

/** The reporting mode, the named manager and the Dotted-line Managers. Audit actions `people.reporting_line.changed` and `.corrected`. */
export const reportingLineTimeline = defineTimeline({
  name: 'people.reporting_line',
  table: peopleReportingLine,
  subject: relationshipKind,
  originRequired: true,
  anchors,
});
