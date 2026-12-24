/**
 * Processing Registry declarations of operation group `structures` of the `compensation` area.
 * Spread into the area's `privacy.ts`.
 *
 * - `compensation.structure_history`: grades, mappings, Pay Plans and structures are Organization
 *   configuration and hold no personal data; the only personal datum is the Host User id each
 *   Timeline row keeps as who recorded it, classified `directory` by the timeline kernel.
 * - `compensation.pay_placement`: the Pay Placement of each relationship (class `compensation`),
 *   on the contract, kept with the personnel record (`labour.records`).
 * - `compensation.off_cycle_changes`: Off-cycle Pay Changes, whose proposal and justification are
 *   `compensation_planning` until applied (ADR 0061), and who proposed them (`directory`); a
 *   legitimate interest, kept with the personnel record because an applied one is the evidence of
 *   the decision behind a Movement. The forms say not to record health or other sensitive facts in
 *   a justification.
 */
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { eraseOffCycleChanges, erasePlacements, exportOffCycleChanges, exportPlacements } from './privacy-handlers';
import { compensationJobGradeMappingVersion, compensationOffCycleChange, compensationPayPlacement, compensationPayStructureVersion, compensationPlacementSubject } from './schema';

export const privacy = [
  {
    activity: 'compensation.structure_history',
    purposeKey: 'huvela.compensation.structures.privacy.history',
    dataClasses: ['directory'],
    tables: [compensationJobGradeMappingVersion, compensationPayStructureVersion],
    legalBasis: 'legitimate_interest',
    retention: 'org.structure_history',
  },
  {
    activity: 'compensation.pay_placement',
    purposeKey: 'huvela.compensation.structures.privacy.placement',
    dataClasses: ['compensation', 'directory'],
    tables: [compensationPayPlacement, compensationPlacementSubject],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: (ctx: OperationContext, personId: Id) => exportPlacements(ctx, personId),
    erase: (ctx: OperationContext, personId: Id, scope: ErasureScope) => erasePlacements(ctx, personId, scope),
  },
  {
    activity: 'compensation.off_cycle_changes',
    purposeKey: 'huvela.compensation.structures.privacy.off_cycle',
    dataClasses: ['compensation_planning', 'directory'],
    tables: [compensationOffCycleChange],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
    export: (ctx: OperationContext, personId: Id) => exportOffCycleChanges(ctx, personId),
    erase: (ctx: OperationContext, personId: Id, scope: ErasureScope) => eraseOffCycleChanges(ctx, personId, scope),
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
