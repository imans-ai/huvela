/**
 * Processing Registry declaration of operation group `spine` of the `people` area. Spread into the
 * area's `privacy.ts`.
 *
 * - `people.workforce_statistics` (ADR 0162): the Population Spine's coded coordinates (Legal
 *   Entity, Establishment, unit, Job, kind, Worker Category, contract type, full-time equivalent,
 *   dates, Separation Class) and the Cost Allocation projection, class `employment`, treated as
 *   pseudonymised personal data. Default basis legitimate interest; the Organization records its
 *   assessment in the Processing Registry's legal-basis notes (`setProcessingOverlay`) and may
 *   switch the activity off (`saveSpineSettings`). It counts in open-tier statistics
 *   (`countsInOpenTierStatistics`): while the personnel record is retained-restricted, its rows
 *   count only in open-tier Metrics, and they are deleted with that record at disposal. An
 *   objection deletes the Person's rows at once and keeps them out of every new computation. Kept
 *   with the personnel record (`labour.records`). Needs a privacy specialist's validation before
 *   release (ADR 0162, "Consequences").
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { WORKFORCE_STATISTICS } from './keys';
import { eraseSpine, exportSpine, objectToSpine } from './privacy-handlers';
import { peopleSpine, peopleSpineAllocation } from './schema';

export const privacy = [
  {
    activity: WORKFORCE_STATISTICS,
    purposeKey: 'huvela.people.spine.privacy.workforce_statistics',
    dataClasses: ['employment'],
    tables: [peopleSpine, peopleSpineAllocation],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
    countsInOpenTierStatistics: true,
    export: exportSpine,
    erase: eraseSpine,
    onObjection: objectToSpine,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
