/**
 * Reference defaults of operation group `reviews` of the `compensation` area (ADR 0061),
 * inserted once into every Organization:
 *
 * - the reference profile **compensation planner** (`compensation.compensation_planner`),
 *   issued by a review's launch as a temporary area Grant over the planner's rows of that review
 *   only: `huvela.pay_reviews.plan`, `huvela.team.use` and both pay class codes, with `directory`,
 *   `employment`, `compensation` and `compensation_planning`;
 * - the administrator profile gains the codes of the review's commands (launch, release, plan);
 * - the document type `compensation_letter`, under which delivered letters are stored, as a starter
 *   item of the documents kernel's document-type Catalog.
 *
 * Item keys start with the group's name.
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { catalogStarterItems } from '../../../kernel/catalog';
import { documentType } from '../../../kernel/documents';
import { type ModuleDefaults, defineDefaults } from '../../../kernel/seeding';
import { PLANNER_PROFILE } from './kinds';
import { LETTER_DOCUMENT_TYPE } from './letters';

const items = [
  defineReferenceProfile({
    key: PLANNER_PROFILE,
    labelKey: 'huvela.compensation.reviews.profiles.compensation_planner',
    version: 1,
    capabilities: ['huvela.pay_reviews.plan', 'huvela.team.use', 'huvela.compensation.read', 'huvela.compensation_planning.read'],
    dataClasses: ['directory', 'employment', 'compensation', 'compensation_planning'],
  }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: ['huvela.pay_reviews.launch', 'huvela.pay_reviews.release', 'huvela.pay_reviews.plan'] }),
  ...catalogStarterItems(documentType, [{ code: LETTER_DOCUMENT_TYPE, labelKey: 'huvela.compensation.reviews.document_types.compensation_letter' }]),
].map(item => ({ ...item, key: `reviews.${item.key}` }));

export const defaults: ModuleDefaults | null = defineDefaults(items);
