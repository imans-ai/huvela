/**
 * Reference defaults of operation group `closing` of the `worktime` area. Joined by the area's
 * `defaults.ts`; every item key starts with the group's name.
 *
 * - The Document type the Time Statement is stored under, a starter item of the documents kernel's
 *   document-type Catalog.
 * - The time administrator (`timeclock.time_administrator`) gains `huvela.time.close` with `time`:
 *   its holders close, waive and resolve impacts over their Grant's population. Reopening also
 *   needs the Host Permission `huvela.time.reopen` (admin and owner Roles). The administrator gains
 *   the same code.
 *
 * Storing the statement and asking for its Acceptance needs no `huvela.documents.manage`: closing
 * stores it for the Organization under its own capability (`storeDocumentFor`).
 */
import { extendReferenceProfile } from '../../../kernel/access';
import { catalogStarterItems } from '../../../kernel/catalog';
import { documentType } from '../../../kernel/documents';
import { type ModuleDefaults, defineDefaults } from '../../../kernel/seeding';
import { CLOSE_CAPABILITY } from './kinds';
import { STATEMENT_DOCUMENT_TYPE } from './statement';

const TIME_ADMINISTRATOR = 'timeclock.time_administrator';

export const defaults: ModuleDefaults = defineDefaults([
  ...catalogStarterItems(documentType, [{ code: STATEMENT_DOCUMENT_TYPE, labelKey: 'huvela.worktime.closing.document_types.time_statement' }]),
  extendReferenceProfile({ profile: TIME_ADMINISTRATOR, version: 1, capabilities: [CLOSE_CAPABILITY], dataClasses: ['time'] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: [CLOSE_CAPABILITY] }),
].map(item => ({ ...item, key: `closing.${item.key}` })));
