import { defineCatalogKind } from '../../../kernel/catalog';

export const safetyCatalogs = [
  defineCatalogKind({ key: 'safety.hazard_agent', labelKey: 'huvela.safety.register.hazard_agent' }),
  defineCatalogKind({ key: 'safety.technical_document_type', labelKey: 'huvela.safety.register.documents' }),
] as const;
