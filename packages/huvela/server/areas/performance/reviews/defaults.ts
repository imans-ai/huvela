/**
 * Reference defaults of operation group `reviews` of the `performance` area,
 * inserted once into every Organization:
 *
 * - the document type `performance_result`, under which Result Documents are stored, as a starter
 *   item of the documents kernel's document-type Catalog;
 * - the reference Access Profiles: the employee profile gains `huvela.performance.participate`; the
 *   HR generalist gains `.participate`, `.view` and `.manage` with the class `performance`; the
 *   administrator gains them with `.configure`.
 *
 * Item keys start with the group's name.
 */
import { extendReferenceProfile } from '../../../kernel/access';
import { catalogStarterItems } from '../../../kernel/catalog';
import { documentType } from '../../../kernel/documents';
import { type ModuleDefaults, defineDefaults } from '../../../kernel/seeding';
import { PERFORMANCE_CONFIGURE, PERFORMANCE_MANAGE, PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW } from '../templates/common';
import { RESULT_DOCUMENT_TYPE } from './release';
import { CONTEST_DECIDE, RESULTS_AMEND, RESULTS_READ } from './results';

const items = [
  ...catalogStarterItems(documentType, [{ code: RESULT_DOCUMENT_TYPE, labelKey: 'huvela.performance.document_types.performance_result' }]),
  extendReferenceProfile({ profile: 'employee', version: 1, capabilities: [PERFORMANCE_PARTICIPATE] }),
  extendReferenceProfile({ profile: 'hr_generalist', version: 2, capabilities: [PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW, PERFORMANCE_MANAGE, CONTEST_DECIDE], dataClasses: ['performance'] }),
  extendReferenceProfile({ profile: 'administrator', version: 2, capabilities: [PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW, PERFORMANCE_MANAGE, PERFORMANCE_CONFIGURE, CONTEST_DECIDE, RESULTS_AMEND, RESULTS_READ], dataClasses: ['performance'] }),
].map(item => ({ ...item, key: `reviews.${item.key}` }));

export const defaults: ModuleDefaults | null = defineDefaults(items);
