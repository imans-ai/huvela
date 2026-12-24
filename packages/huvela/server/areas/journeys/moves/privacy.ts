/**
 * Processing Registry declarations of operation group `moves` of the `journeys` area. Spread into
 * the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { journeysMoveKit } from './schema';

export const privacy = [{
  activity: 'journeys.move_kit', purposeKey: 'huvela.journeys.moves.title', legalBasis: 'legitimate_interest', retention: 'labour.records',
  dataClasses: ['employment'], tables: [journeysMoveKit],
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
