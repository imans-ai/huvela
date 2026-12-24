/**
 * Reference defaults of operation group `programming` of the `time-off` area: the document types
 * the vacation's paperwork is stored under, as starter items of the documents kernel's
 * document-type Catalog. Insert-only; item keys start with the group's name.
 */
import { catalogStarterItems } from '../../../kernel/catalog';
import { documentType } from '../../../kernel/documents';
import { type ModuleDefaults, defineDefaults } from '../../../kernel/seeding';
import { AGREEMENT_TYPE, NOTICE_TYPE } from './paperwork';

const items = catalogStarterItems(documentType, [
  { code: NOTICE_TYPE, labelKey: 'huvela.time_off_programming.document_types.vacation_notice' },
  { code: AGREEMENT_TYPE, labelKey: 'huvela.time_off_programming.document_types.vacation_agreement' },
]).map(item => ({ ...item, key: `programming.${item.key}` }));

export const defaults: ModuleDefaults | null = defineDefaults(items);
