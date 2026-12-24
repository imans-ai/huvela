/**
 * What serves a Person's personal data: the Country Packs of their confirmed and pending
 * relationships (or, with none, of the Organization's default country), with the policy bounds and
 * statutory groups of the `people.personalData` port and the pack fields of the `people.identity`
 * port; and the relationship a request is decided under (access and the Approval Case).
 *
 * A pack that has not implemented `people.personalData` sets no bound and marks nothing statutory.
 */
import { capability, portFor } from '../../../../kernel/country';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { getLegalEntity } from '../../../../kernel/structure';
import { LocalDate } from '../../../../kernel/time';
import { relationshipsOf } from '../../relationships/core/reads';
import { defaultCountry, identityFor } from '../persons/identity';
import type { ServingPack } from './domain/pack-data';
import type { FieldGroup, PolicyBound } from './domain/policy';
import { type PeoplePersonalDataPort, peoplePersonalDataPort } from './ports';

/** The bounds of a country's pack on a date: none when the pack has not implemented the port. */
export function personalDataFor(country: string | null, on: LocalDate): PeoplePersonalDataPort | null {
  if (country === null) return null;
  if (capability({ country }, peoplePersonalDataPort, on).level === 'unsupported') return null;
  return portFor({ country }, peoplePersonalDataPort, on);
}

export interface PersonServing {
  /** The relationship (and its Legal Entity) a request about the Person is decided under; `null` without one. */
  readonly anchor: { readonly relationshipId: Id; readonly legalEntityId: Id } | null;
  /** The Legal Entities of the Person's confirmed and pending relationships, with their country. */
  readonly legalEntities: readonly { readonly id: Id; readonly country: string }[];
  /** The packs serving the Person's identity, each once. */
  readonly identities: readonly ServingPack[];
  readonly bounds: readonly PolicyBound[];
  /** Per Legal Entity, the field groups its pack reports. */
  statutory(group: FieldGroup): readonly Id[];
}

/** What serves a Person on a date. */
export async function servingOf(ctx: OperationContext, personId: Id, on: LocalDate): Promise<PersonServing> {
  const relationships = (await relationshipsOf(ctx, { personId })).filter(item => item.recordState !== 'cancelled');
  const current = relationships.filter(item => item.recordState === 'confirmed' && LocalDate.compare(item.start, on) <= 0 && (item.end === null || LocalDate.compare(on, item.end) <= 0));
  const chosen = current[0] ?? relationships.filter(item => item.recordState === 'confirmed').at(-1) ?? relationships[0] ?? null;
  const legalEntities: { id: Id; country: string }[] = [];
  for (const id of new Set(relationships.map(item => item.legalEntityId))) {
    legalEntities.push({ id, country: (await getLegalEntity(ctx, { id })).country });
  }
  const countries = legalEntities.length > 0 ? [...new Set(legalEntities.map(item => item.country))] : [await defaultCountry(ctx)];
  const identities = new Map<string, ServingPack>();
  const bounds: PolicyBound[] = [];
  const statutoryByCountry = new Map<string, readonly FieldGroup[]>();
  for (const country of countries) {
    const identity = identityFor(country, on);
    identities.set(identity.pack, { pack: identity.pack, packData: identity.port.packData, requiredFields: identity.port.requiredFields });
    const port = personalDataFor(country, on);
    if (port) {
      bounds.push(...port.bounds);
      if (country) statutoryByCountry.set(country, port.statutoryGroups);
    }
  }
  return {
    anchor: chosen ? { relationshipId: chosen.id, legalEntityId: chosen.legalEntityId } : null,
    legalEntities,
    identities: [...identities.values()],
    bounds,
    statutory: group => legalEntities.filter(entity => statutoryByCountry.get(entity.country)?.includes(group)).map(entity => entity.id),
  };
}

/** The bounds of every pack of the Organization's Legal Entities: what an Organization-wide policy must respect. */
export function boundsOfCountries(countries: readonly string[], on: LocalDate): PolicyBound[] {
  return [...new Set(countries)].flatMap(country => personalDataFor(country, on)?.bounds ?? []);
}
