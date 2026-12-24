/**
 * Processing Registry declarations of operation group `relationships/core` of the `people` area.
 * Spread into the area's `privacy.ts`.
 *
 * - `people.personnel_record`: the personnel record: Employment Relationships, their status and
 *   contract terms, and the Movements that decided them; classes `employment` and `directory` (the
 *   work contact, who asked). Default basis: the contract (legal obligation where the pack says
 *   so); kept for the pack's labour records rule after the end of the last relationship (in Brazil
 *   a conservative five years plus the filing window; not legal advice). A cancelled
 *   pre-hire ends the purpose at cancellation. The placement group's four Timelines (work setting,
 *   assignment, Cost Allocation, Reporting Line) belong to the same record.
 *
 * The export handler returns every relationship with its rows, history included, the placement
 * groups' rows beside them; the erase handler deletes the facts of one Legal Entity's relationships
 * (the placement rows first, as they point at the Movements) and keeps tombstones. The Population
 * Spine derived from them goes with them (ADR 0162: deleted with the record, no token kept).
 */
import type { ErasureScope, ProcessingDeclaration } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { PLACEMENT_TABLES, erasePlacement, exportPlacement } from '../placement/privacy-handlers';
import { eraseSpine } from '../../spine/privacy-handlers';
import { erasePersonnelRecord, exportPersonnelRecord } from './privacy-handlers';
import { peopleContractTerms, peopleMovement, peopleRelationship, peopleRelationshipStatus } from './schema';

export const privacy = [
  {
    activity: 'people.personnel_record',
    purposeKey: 'huvela.people.relationships_core.privacy.personnel_record',
    dataClasses: ['employment', 'directory'],
    tables: [peopleRelationship, peopleRelationshipStatus, peopleContractTerms, peopleMovement, ...PLACEMENT_TABLES],
    legalBasis: 'contract',
    retention: 'labour.records',
    async export(ctx: OperationContext, personId: Id) {
      const relationships = await exportPersonnelRecord(ctx, personId);
      const placement = await exportPlacement(ctx, relationships.map(relationship => relationship.id as Id));
      return relationships.map(relationship => ({ ...relationship, ...placement.get(relationship.id as Id) }));
    },
    async erase(ctx: OperationContext, personId: Id, scope: ErasureScope) {
      await eraseSpine(ctx, personId, scope);
      await erasePlacement(ctx, personId, scope);
      await erasePersonnelRecord(ctx, personId, scope);
    },
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
