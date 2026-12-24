/**
 * Server entry point of the `catalog` kernel module: Catalogs, the coded lists areas use, with
 * Official Items from the Country Packs and the Organization's own.
 *
 * The module's only public surface (ADR 0010).
 *
 * - Declaring: `defineCatalogKind({ key, labelKey, descriptionKey?, dataset?, project? })` in the
 *   area's own code (or a pack's, through `./ports.ts`) and `registerCatalogKind` from its
 *   composition file. A pack ships the Official Items as a Statutory Dataset under the kind's
 *   `dataset` key (`OfficialCatalogContent`: the items and whether an Organization Item must be
 *   mapped), or, when the dataset is a statutory table in the area's own shape, the kind declares
 *   `project`, which reads each version as `OfficialCatalogContent`. Starter items an area offers
 *   every Organization go into its `defaults.ts` with `catalogStarterItems`.
 * - Reading: `catalogItems(ctx, { kind, on?, legalEntityId? })`, the items offered on a date (for a
 *   Legal Entity: its pack's Official Items and the Organization Items usable for it);
 *   `resolveCatalogItem(ctx, { kind, code, on, legalEntityId })`, what a stored code means and the
 *   official code it stands for, refused where a required mapping is missing.
 * - Changing an Organization Item: `addCatalogItem`, `relabelCatalogItem`, `deactivateCatalogItem`,
 *   `mapCatalogItem` (each with `If-Match` but the first).
 * - Settings: `catalogKindList`, `catalogKindDetail`.
 *
 * Hidden: Official versus Organization Items and the table version an official code came from;
 * reading the table of the pack serving a Legal Entity on the date; refusing an official code for an
 * Organization Item; checking mappings against the table in force; active dates. Never exposed:
 * behaviour on an item (a "type" that carries rules is an area table referencing an item), deleting
 * an item, editing or relabelling an Official Item.
 */
export { CATALOG_SOURCES, resolveLabel } from './domain/items';
export type { CatalogLabels, CatalogSource, OfficialMapping } from './domain/items';
export { defineCatalogKind, educationLevel } from './ports';
export type { CatalogKind, CatalogKindDefinition, OfficialCatalogContent, OfficialCatalogEntry } from './ports';
export { catalogKind, catalogKinds, registerCatalogKind } from './registry';
export {
  addCatalogItem, catalogItemKind, catalogItems, catalogKindDetail, catalogKindList, catalogStarterItems, deactivateCatalogItem,
  mapCatalogItem, relabelCatalogItem, resolveCatalogItem,
} from './items';
export type {
  CatalogItemInput, CatalogItemView, CatalogItemsView, CatalogKindDetail, CatalogKindView, CatalogKindsView, OfficialTableView,
  OrganizationItemView, ResolvedCatalogItem,
} from './items';
export { registerCatalog } from './registration';
export * as catalogInputs from './inputs';
