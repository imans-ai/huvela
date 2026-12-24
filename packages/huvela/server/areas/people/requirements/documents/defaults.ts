/**
 * Reference defaults of operation group `requirements/documents` of the `people` area: the starter
 * document types the `documents` kernel does not seed and the `generic` pack's requirements name
 * (identity document, work permit, internship agreement, service contract), inserted once into
 * every Organization's document-type Catalog and left alone once it holds the code. Their policies
 * are the pack's defaults until the Organization saves its own, so a pack release that changes a
 * default reaches every Organization that kept it. Keys start with the group's name.
 */
import { catalogStarterItems } from '../../../../kernel/catalog';
import { documentType } from '../../../../kernel/documents';
import { defineDefaults } from '../../../../kernel/seeding';

export const STARTER_TYPES = ['identity_document', 'work_permit', 'internship_agreement', 'service_contract'] as const;

export const defaults = defineDefaults(
  catalogStarterItems(documentType, STARTER_TYPES.map(code => ({ code, labelKey: `huvela.documents.types.${code}` })))
    .map(item => ({ ...item, key: `requirements-documents.${item.key}` })),
);
