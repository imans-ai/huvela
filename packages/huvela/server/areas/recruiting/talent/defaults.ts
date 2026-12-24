/**
 * Reference defaults of operation group `talent` of the `recruiting` area, joined by the area's
 * `defaults.ts`: the starter skill tags of the Catalog `recruiting.tag` and the CV's document type,
 * a starter item of the `documents` kernel's Catalog. Their names come from the locale files. Item
 * keys start with the group's name.
 */
import { catalogStarterItems } from '../../../kernel/catalog';
import { documentType } from '../../../kernel/documents';
import { type ModuleDefaults, defineDefaults } from '../../../kernel/seeding';
import { CV_DOCUMENT_TYPE, STARTER_TAGS, tagCatalog } from './kinds';

const items = [
  ...catalogStarterItems(tagCatalog, STARTER_TAGS.map(code => ({ code, labelKey: `huvela.recruiting.talent.tags.${code}` }))),
  ...catalogStarterItems(documentType, [{ code: CV_DOCUMENT_TYPE, labelKey: 'huvela.recruiting.talent.document_types.cv' }]),
].map(item => ({ ...item, key: `talent.${item.key}` }));

export const defaults: ModuleDefaults | null = defineDefaults(items);
