/**
 * Client entry point of the `catalog` kernel module: Catalogs. Never imports `server/` (ADR 0010);
 * the response types in `./types` mirror the routes under `/api/huvela/ui/catalog/`.
 *
 * - For any form: `useCatalogOptions(kind, { legalEntityId?, on? })`, the select options of a kind
 *   with each label already chosen for the reader (the Organization's label in the reader's locale,
 *   then its default locale, then any; else the system label; else the code); `itemLabel` for one
 *   item.
 * - Settings: `useCatalogKinds`, `useCatalogKind(kind)`, `useDeactivateCatalogItem()`, and
 *   `CatalogItemForm` (add, relabel and map an Organization Item).
 */
export { useAddCatalogItem, useCatalogKind, useCatalogKinds, useCatalogOptions, useDeactivateCatalogItem, useMapCatalogItem, useRelabelCatalogItem } from './queries';
export { LABEL_LOCALES, NO_MAPPING, catalogOptions, itemLabel, resolveLabel } from './types';
export type { CatalogItem, CatalogItems, CatalogKindDetail, CatalogKindView, CatalogKinds, OfficialMapping, OfficialTable, OrganizationItem } from './types';
export { default as CatalogItemForm } from './CatalogItemForm.vue';
