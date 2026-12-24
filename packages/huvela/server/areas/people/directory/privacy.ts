/**
 * Processing Registry declarations of operation group `directory` of the `people` area. Spread into
 * the area's `privacy.ts`.
 *
 * - `people.directory_publication`: publishing colleagues to each other in the Directory and the
 *   org chart, class `directory`, basis legitimate interest (opt-in fields by the person's choice,
 *   held by the profile group). Publication ends at the end of the last day: the allow-listed query
 *   stops listing the person, so nothing is stored for it here. What this group stores is the
 *   Visibility Restriction (who, period, who set it; the reason is `personal_identity`), kept with
 *   the personnel record as the record of a safety decision (`labour.records`). Not legal advice;
 *   listed for specialist validation with the question of an Organization-wide directory across
 *   Legal Entities.
 *
 * The export handler returns the periods and reasons (who set them is another person's data and is
 * left out); the erase handler deletes the rows.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { eraseRestrictions, exportRestrictions } from './directory-at';
import { peopleVisibilityRestriction } from './schema';

export const privacy = [
  {
    activity: 'people.directory_publication',
    purposeKey: 'huvela.people.directory.privacy.directory_publication',
    dataClasses: ['directory', 'personal_identity'],
    tables: [peopleVisibilityRestriction],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
    export: exportRestrictions,
    erase: eraseRestrictions,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
