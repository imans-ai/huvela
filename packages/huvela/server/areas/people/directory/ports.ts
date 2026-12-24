/**
 * Ports declared by operation group `directory` of the `people` area (registries other groups
 * fill). Re-exported by the area's `ports.ts`.
 *
 * - `registerPublishedProfiles({ id, published(ctx, { personIds }) })`: the opt-in fields each
 *   Person chose to publish in the Directory (pronouns, birthday as day and month, personal phone,
 *   about, languages, links) and the published photo, supplied by the profile group. The Directory
 *   cuts every answer to its allow-list (`domain/listing.ts`, `publishedFields`), so a source can
 *   never widen what a card shows. With nothing registered, cards show the default fields only.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';

export interface PublishedProfileSource {
  /** `<group>.<name>`. */
  readonly id: string;
  /**
   * What each Person published, keyed by Person id; a Person who published nothing is left out.
   * Values use the field names of `PublishedFields`; anything else is ignored.
   */
  published(ctx: OperationContext, input: { readonly personIds: readonly Id[] }): Promise<ReadonlyMap<Id, Readonly<Record<string, unknown>>>>;
}

const sources = new Map<string, PublishedProfileSource>();

/** Registers a source of published profile fields, from the owning group's composition file. Returns the unregistration, for tests. */
export function registerPublishedProfiles(source: PublishedProfileSource): () => void {
  const taken = sources.get(source.id);
  if (taken && taken !== source) throw new TypeError(`Published-profile source ${source.id} is registered twice`);
  sources.set(source.id, source);
  return () => {
    if (sources.get(source.id) === source) sources.delete(source.id);
  };
}

export const publishedProfileSources = (): readonly PublishedProfileSource[] => [...sources.values()];
