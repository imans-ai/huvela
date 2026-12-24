/**
 * The Catalog Kinds areas and packs declared, registered once at boot from composition files.
 */
import { HuvelaError } from '../errors';
import type { CatalogKind } from './ports';

const kinds = new Map<string, CatalogKind>();

/**
 * Registers Catalog Kinds. Registering the same kind again does nothing; another kind with a taken
 * key is refused. Returns the unregistration, for tests.
 */
export function registerCatalogKind(...entries: CatalogKind[]): () => void {
  const added: CatalogKind[] = [];
  for (const kind of entries) {
    const taken = kinds.get(kind.key);
    if (taken === kind) continue;
    if (taken) {
      for (const item of added) kinds.delete(item.key);
      throw new TypeError(`Catalog Kind ${kind.key} is registered twice`);
    }
    kinds.set(kind.key, kind);
    added.push(kind);
  }
  return () => {
    for (const item of added) {
      if (kinds.get(item.key) === item) kinds.delete(item.key);
    }
  };
}

/** A registered kind, or a typed `not_found` naming it. */
export function catalogKind(key: string): CatalogKind {
  const found = kinds.get(key);
  if (!found) {
    throw new HuvelaError('not_found', {
      i18nKey: 'huvela.catalog.errors.unknown_kind',
      params: { kind: key },
      message: `catalog: no Catalog Kind ${key}`,
    });
  }
  return found;
}

/** Every registered kind, by key. */
export function catalogKinds(): readonly CatalogKind[] {
  return [...kinds.values()].sort((a, b) => a.key.localeCompare(b.key));
}
