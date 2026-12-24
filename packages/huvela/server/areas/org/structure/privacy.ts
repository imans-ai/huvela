/**
 * Processing Registry declarations of operation group `structure` of the `org` area. Spread into
 * the area's `privacy.ts`.
 *
 * The organisation structure holds no personal data ("Processing Registry and retention": the `org`
 * area holds none): units, Jobs and Cost Centres refer to no person, and a unit's head or members
 * are `people`'s facts. The only personal datum is the Host User id each version row of a Timeline
 * keeps as who recorded it, classified `directory` by the timeline kernel and kept as long as the
 * row, for the history of the structure; there is no export or erase handler by Person id, because
 * no Person is named.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { orgJobVersion, orgUnitVersion } from './schema';

export const privacy = [
  {
    activity: 'org.structure_history',
    purposeKey: 'huvela.org.structure.privacy.history',
    dataClasses: ['directory'],
    tables: [orgUnitVersion, orgJobVersion],
    legalBasis: 'legitimate_interest',
    retention: 'org.structure_history',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
