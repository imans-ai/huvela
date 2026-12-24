/**
 * The `people` adapter of the people port (`server/kernel/people-port`), complete: what kernel
 * modules ask about persons, answered by the area. It joins the operations of the persons group
 * (display names, picker search), of `relationships/core` (employment facts, a Person's
 * relationships), of `relationships/placement` (the work setting, unit membership and the "in
 * units" predicate) and of this group (manager, reports, the reporting-line predicate, unit heads,
 * and the Relationship Predicates over all of them).
 * Registered in every environment from this group's composition file; it replaces the development
 * cast adapter. The harness fake stays for kernel tests.
 */
import type { PeoplePort } from '../../../kernel/people-port';
import { personsPeoplePort } from '../identity/persons/names';
import { relationshipsPeoplePort } from '../relationships/core/reads';
import { placementPeoplePort } from '../relationships/placement';
import { relationshipCondition, relationshipFactsOn } from './predicates';
import { reportingLineCondition } from './projection';
import { managerOf, reports, unitHeadOf } from './resolve';

export const peoplePortAdapter: PeoplePort = {
  employment: (ctx, input) => relationshipsPeoplePort.employment(ctx, input),
  relationshipsOf: (ctx, input) => relationshipsPeoplePort.relationshipsOf(ctx, input),
  relationshipHistory: (ctx, input) => relationshipsPeoplePort.relationshipHistory(ctx, input),
  workSetting: (ctx, input) => placementPeoplePort.workSetting(ctx, input),
  async managerOf(ctx, { relationshipId, on, level }) {
    return managerOf(ctx, { relationshipId, date: on, ...(level ? { level } : {}) });
  },
  async reports(ctx, { managerRelationshipId, on, depth }) {
    return (await reports(ctx, { relationshipId: managerRelationshipId, date: on, depth })).ids;
  },
  async reportingLineWhere(ctx, { managerRelationshipIds, on, depth, column }) {
    return reportingLineCondition(ctx, { managerIds: managerRelationshipIds, on, column, ...(depth !== undefined ? { depth } : {}) });
  },
  inUnitsWhere: (ctx, input) => placementPeoplePort.inUnitsWhere(ctx, input),
  relationshipWhere: (ctx, input) => relationshipCondition(ctx, input),
  relationshipFacts: (ctx, input) => relationshipFactsOn(ctx, input),
  unitsOf: (ctx, input) => placementPeoplePort.unitsOf(ctx, input),
  unitHead: (ctx, input) => unitHeadOf(ctx, input),
  displayNames: (ctx, input) => personsPeoplePort.displayNames(ctx, input),
  search: (ctx, input) => personsPeoplePort.search(ctx, input),
};
