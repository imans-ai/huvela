/**
 * What an area and a Country Pack build Catalogs with (ADR 0010). Packs import this file, the pure
 * kernel modules and their own files, nothing else.
 *
 * - `defineCatalogKind({ key, labelKey, descriptionKey?, dataset?, project?, example? })`: a Catalog
 *   Kind, declared in code by the area (or pack) that uses it and registered from its composition
 *   file (`registerCatalogKind`). `dataset` names the Statutory Dataset its Official Items come
 *   from; without one the kind holds Organization Items only. `descriptionKey` is the copy the
 *   Catalog page shows under the kind's name.
 * - `OfficialCatalogContent`: what a pack's dataset for a kind holds, one version per table
 *   version: the items (code and copy key, both fixed) and whether an Organization Item must be
 *   mapped to one of them before it can be used for that pack's Legal Entities.
 * - `project`: for a kind whose Official Items come from a dataset in another shape (a statutory
 *   dataset with the full attributes an area reads, such as time off's `time-off.absence-types`),
 *   the pure function that reads one version's content as `OfficialCatalogContent`. One dataset
 *   serves both the area and the Catalog, so the codes and labels shown on the Catalog page are
 *   those the area uses, under the same version and pin.
 *
 * The kind `people.education_level` is declared here as an example, with the `br` and `generic`
 * tables; the people area uses it under that key.
 */

/** One Official Item as a pack's table lists it. A `type`, so that it is a JSON value. */
export type OfficialCatalogEntry = {
  /** The code the official table gives it (`07`), never reused by an Organization Item. */
  readonly code: string;
  /** Copy key of its name, in the pack's locale file. */
  readonly labelKey: string;
};

/** The content of one version of a pack's dataset for a Catalog Kind. */
export type OfficialCatalogContent = {
  /** Whether an Organization Item must map to one of these items to be used for this pack's Legal Entities. */
  readonly mappingRequired: boolean;
  readonly items: readonly OfficialCatalogEntry[];
};

/** A Catalog Kind, declared in code. */
export interface CatalogKind {
  /** `<module>.<name>` (`people.movement_reason`). */
  readonly key: string;
  /** Copy key of the kind's name. */
  readonly labelKey: string;
  /** Copy key of what the kind is for, shown on the Catalog page, or `null`. */
  readonly descriptionKey: string | null;
  /** The Statutory Dataset key (`people.movement-reasons`) its Official Items come from, or `null`. */
  readonly dataset: string | null;
  /** Reads one version of `dataset` as Official Items, or `null` when the dataset is in the Catalog's shape. */
  readonly project: ((content: unknown) => OfficialCatalogContent) | null;
  /** An example declaration: a kind declared by this module for another area to use. */
  readonly example: boolean;
}

const KIND_KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;
const DATASET_KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/;

/** What declaring a Catalog Kind takes; `Content` is the shape of the dataset a `project` reads. */
export interface CatalogKindDefinition<Content> {
  readonly key: string;
  readonly labelKey: string;
  readonly descriptionKey?: string | null;
  readonly dataset?: string | null;
  readonly project?: ((content: Content) => OfficialCatalogContent) | null;
  readonly example?: boolean;
}

/**
 * Declares a Catalog Kind: `key` is `<module>.<name>`; `dataset` is a Statutory Dataset key;
 * `project`, given only with a `dataset`, reads that dataset's content as Official Items.
 */
export function defineCatalogKind<Content = OfficialCatalogContent>(definition: CatalogKindDefinition<Content>): CatalogKind {
  if (!KIND_KEY.test(definition.key)) throw new TypeError(`A Catalog Kind is named <module>.<name>, not "${definition.key}"`);
  if (!definition.labelKey) throw new TypeError(`Catalog Kind ${definition.key} needs a labelKey`);
  const dataset = definition.dataset ?? null;
  if (dataset !== null && !DATASET_KEY.test(dataset)) throw new TypeError(`Catalog Kind ${definition.key}: "${dataset}" is not a dataset key`);
  const project = definition.project ?? null;
  if (project !== null && dataset === null) throw new TypeError(`Catalog Kind ${definition.key}: a projection needs a dataset`);
  return Object.freeze({
    key: definition.key,
    labelKey: definition.labelKey,
    descriptionKey: definition.descriptionKey ?? null,
    dataset,
    project: project as ((content: unknown) => OfficialCatalogContent) | null,
    example: definition.example ?? false,
  });
}

/** Checks a pack's table for a kind: distinct, non-empty codes, each with a copy key. */
export function checkOfficialContent(kind: string, content: unknown): OfficialCatalogContent {
  const value = content as OfficialCatalogContent;
  if (typeof value !== 'object' || value === null || typeof value.mappingRequired !== 'boolean' || !Array.isArray(value.items)) {
    throw new TypeError(`The official table of ${kind} is { mappingRequired, items }`);
  }
  const codes = new Set<string>();
  for (const item of value.items) {
    if (!item.code || !item.labelKey) throw new TypeError(`An official item of ${kind} has a code and a labelKey`);
    if (codes.has(item.code)) throw new TypeError(`The official table of ${kind} lists ${item.code} twice`);
    codes.add(item.code);
  }
  return value;
}

/** The example kind: a person's education level, with the `br` and `generic` tables. */
export const educationLevel = defineCatalogKind({
  key: 'people.education_level',
  labelKey: 'huvela.catalog.kinds.education_level',
  dataset: 'catalog.education-level',
  example: true,
});
