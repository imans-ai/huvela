/**
 * Processing Registry declarations of operation group `relationships/external` of the `people`
 * area. Spread into the area's `privacy.ts`.
 *
 * - `people.classification_review`: the confidential Classification Reviews of contractors and
 *   external workers: answers to the indicator questions, the reviewer's conclusion and outcome,
 *   the next review date. Class `employment`; default basis the Organization's legitimate interest
 *   in engaging people lawfully; kept with the personnel record (`labour.records`). Readable only
 *   under `huvela.classification_review.manage`.
 * - `people.external_party`: External Parties that are natural persons (an intern's supervisor at
 *   the school, a sole trader): name, identifier and contact. Class `employment`; basis the
 *   contract the party takes part in; kept with the personnel records that name it. Not a record
 *   about a Person of the area, so there is no export or erase handler: it is never proposed for
 *   disposal by a Person's request, and HR archives a party that is no longer named.
 */
import type { ProcessingDeclaration } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import { eraseClassificationReviews, exportClassificationReviews } from './privacy-handlers';
import { peopleClassificationReview, peopleExternalParty } from './schema';

export const privacy = [
  {
    activity: 'people.classification_review',
    purposeKey: 'huvela.people.relationships_external.privacy.classification_review',
    dataClasses: ['employment'],
    tables: [peopleClassificationReview],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
    export: exportClassificationReviews,
    erase: eraseClassificationReviews,
  },
  {
    activity: 'people.external_party',
    purposeKey: 'huvela.people.relationships_external.privacy.external_party',
    dataClasses: ['employment'],
    tables: [peopleExternalParty],
    legalBasis: 'contract',
    retention: 'labour.records',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
