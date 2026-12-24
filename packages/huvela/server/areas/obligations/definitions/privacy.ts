/**
 * Processing Registry declarations of operation group `definitions` of the `obligations` area.
 * Spread into the area's `privacy.ts`.
 *
 * - `obligations.settings`: the "who files" setting's Timeline, whose only personal data is who
 *   recorded each row (`directory`). Default basis: a legal obligation (it decides who meets the
 *   filing duty); kept under the `obligations.records` rule. The Organization's definitions hold no
 *   personal data.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { obligationsFilerSetting } from './schema';

export const privacy = [
  {
    activity: 'obligations.settings',
    purposeKey: 'huvela.obligations.definitions.privacy.settings',
    dataClasses: ['directory'],
    tables: [obligationsFilerSetting],
    legalBasis: 'legal_obligation',
    retention: 'obligations.records',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
