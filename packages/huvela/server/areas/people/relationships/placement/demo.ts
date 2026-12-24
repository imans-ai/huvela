/**
 * Operation group `relationships/placement`'s share of the `people` area's demo. Its facts travel
 * with each story hire: the relationship core's demo part passes
 * `placementFactsOf` through the `facts` slot of every draft, so the four groups are written by the
 * hire Movement like any other.
 *
 * - Everyone is placed in the story's unit, Job (with the shift leaders' Function), Establishment
 *   and Work Location; the arrangement is remote without a Work Location, hybrid on a flexible
 *   schedule, on site otherwise.
 * - The Cost Allocation is left to the unit's default (copied and stored by the group) except where
 *   the story splits it: the payroll analyst, 60/40 across Administration and Manaus Production.
 * - Reporting lines mix the Organization's default mode (`unit_head`, the units' heads resolved
 *   over four management levels) with named managers: the officer of the logistics company
 *   reports to the operations director (the story's line), the intern to the people manager and
 *   the apprentice to the production coordinator. The Europe Sales manager has a dotted line to the
 *   commercial director.
 *
 * The part itself (`demo`) stays `null`: nothing of this group is seeded apart from a hire.
 *
 * Every hire of an employee or an intern also carries the Working-time Arrangement once `worktime`
 * has registered its fact group: an empty value, which takes the Organization's standard schedule;
 * the `worktime` demo then corrects each one to the story's own arrangement.
 */
import type { DemoRelationship, DemoStory } from '../../../../demo';
import type { AssignmentInput, CostAllocationInput, ReportingLineInput, WorkSettingInput } from './fact-groups';
import { ASSIGNMENT_GROUP, COST_ALLOCATION_GROUP, REPORTING_LINE_GROUP, WORK_SETTING_GROUP } from './fact-groups';
import { factGroup } from '../core/ports';

/** The code `worktime` registers its Working-time Arrangement under (the Movement type table names it). */
const ARRANGEMENT_GROUP = 'worktime.arrangement';

/** Named managers this group adds to the story's own (`manager`), by relationship key. */
const NAMED_MANAGERS: Readonly<Record<string, string>> = {
  'relationship:people-intern': 'relationship:people-manager',
  'relationship:apprentice': 'relationship:production-coordinator',
};

/** The values of the four groups a story relationship's hire carries, by group code. */
export function placementFactsOf(story: DemoStory, relationship: DemoRelationship): Record<string, unknown> {
  const arrangement = relationship.workLocationId === null ? 'remote' : relationship.schedule === 'flexible' ? 'hybrid' : 'on_site';
  const workSetting: WorkSettingInput = { establishmentId: relationship.establishmentId, workLocationId: relationship.workLocationId, arrangement };
  const assignment: AssignmentInput = { unitId: relationship.unitId, jobId: relationship.jobId, functionJobId: relationship.functionId };
  const costAllocation: CostAllocationInput = relationship.costAllocation.length > 1
    ? { shares: relationship.costAllocation.map(share => ({ costCentreId: share.costCentreId, share: share.share })) }
    : {};
  const named = NAMED_MANAGERS[relationship.key];
  const managerRelationshipId = relationship.managerId ?? (named ? story.relationship(named).id : null);
  const dottedLineIds = story.dottedLines.filter(line => line.relationshipId === relationship.id).map(line => line.toId);
  const reportingLine: ReportingLineInput = managerRelationshipId ? { mode: 'explicit', managerRelationshipId, dottedLineIds } : { dottedLineIds };
  return {
    [WORK_SETTING_GROUP]: workSetting,
    [ASSIGNMENT_GROUP]: assignment,
    [COST_ALLOCATION_GROUP]: costAllocation,
    [REPORTING_LINE_GROUP]: reportingLine,
    ...(factGroup(ARRANGEMENT_GROUP) && (relationship.kind === 'employee' || relationship.kind === 'intern') ? { [ARRANGEMENT_GROUP]: {} } : {}),
  };
}

export const demo = null;
