/**
 * Processing Registry declarations of operation group `positions` of the `org` area. Spread into
 * the area's `privacy.ts`.
 *
 * Positions hold no personal data (ADR 0017): a Position names no holder and no manager; who holds
 * it is the people area's Assignment. The only personal datum is the Host User id each version row
 * of the Timeline keeps as who recorded it, classified `directory` by the timeline kernel and kept as
 * long as the row, for the history of the structure, as for units and Jobs.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { orgPositionVersion } from './schema';

export const privacy = [
  {
    activity: 'org.position_history',
    purposeKey: 'huvela.org.positions.privacy.history',
    dataClasses: ['directory'],
    tables: [orgPositionVersion],
    legalBasis: 'legitimate_interest',
    retention: 'org.structure_history',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
