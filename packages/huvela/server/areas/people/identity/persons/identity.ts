/**
 * Which Country Pack serves a Person's identity, and the identifier schemes it offers once the
 * Organization's choice is applied.
 *
 * An identifier belongs to the pack of the country that issued it (a CPF to `br`). A Person with
 * no relationship yet is served by the Organization's default country: the country most of its
 * Legal Entities are in (ties by name), or no country at all before the first Legal Entity. A pack
 * that has not registered `people.identity` is served by the `generic` implementation, and the
 * screens say "records only".
 */
import { capability, packFor, portFor } from '../../../../kernel/country';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import { listLegalEntities } from '../../../../kernel/structure';
import type { LocalDate } from '../../../../kernel/time';
import { effectiveSchemes } from './domain/identifiers';
import { personToday } from './kinds';
import { type IdentifierScheme, type PeopleIdentityPort, peopleIdentityPort } from './ports';
import { primarySchemeSetting, settingValue } from './settings';

const GENERIC = 'generic';
let genericIdentity: PeopleIdentityPort | null = null;

/** Hands the group the `generic` pack's implementation, which serves every pack that has none. Called from composition. */
export function useGenericIdentity(port: PeopleIdentityPort): void {
  genericIdentity = port;
}

export interface ServingIdentity {
  readonly pack: string;
  readonly port: PeopleIdentityPort;
  /** Nothing statutory is checked: the `generic` implementation serves. */
  readonly recordsOnly: boolean;
}

function generic(): PeopleIdentityPort {
  if (!genericIdentity) throw new TypeError('The generic people.identity implementation is not registered (server/composition/people/identity/persons.ts)');
  return genericIdentity;
}

/** The implementation serving a country on a date; `null` country: the `generic` one. */
export function identityFor(country: string | null, on: LocalDate): ServingIdentity {
  if (country === null) return { pack: GENERIC, port: generic(), recordsOnly: true };
  const pack = packFor({ country });
  if (capability({ country }, peopleIdentityPort, on).level === 'unsupported') return { pack: GENERIC, port: generic(), recordsOnly: true };
  return { pack: pack.code, port: portFor({ country }, peopleIdentityPort, on), recordsOnly: pack.code === GENERIC };
}

/** The Organization's default country: where most of its Legal Entities are; `null` before the first. */
export async function defaultCountry(ctx: OperationContext): Promise<string | null> {
  const entities = await listLegalEntities(ctx, { includeInactive: false });
  const counts = new Map<string, number>();
  for (const entity of entities) counts.set(entity.country, (counts.get(entity.country) ?? 0) + 1);
  let best: string | null = null;
  for (const [country, count] of counts) {
    if (best === null || count > counts.get(best)!) best = country;
  }
  return best;
}

export type SchemeView = IdentifierScheme;

export interface SchemesView {
  readonly country: string | null;
  readonly pack: string;
  readonly recordsOnly: boolean;
  /** Whether the Organization chooses the primary and unique scheme (People settings). */
  readonly organizationChoosesPrimary: boolean;
  readonly schemes: readonly SchemeView[];
}

/** The schemes of a country's pack with the Organization's choice of a primary scheme applied. */
export async function schemesFor(ctx: OperationContext, country: string | null, on: LocalDate): Promise<SchemesView & { readonly serving: ServingIdentity }> {
  const serving = identityFor(country, on);
  const chosenPrimary = serving.port.organizationChoosesPrimary ? await settingValue(ctx, primarySchemeSetting) : null;
  const schemes = effectiveSchemes(serving.port.schemes, { organizationChoosesPrimary: serving.port.organizationChoosesPrimary, chosenPrimary })
    .map(scheme => ({ code: scheme.code, labelKey: scheme.labelKey, unique: scheme.unique, primary: scheme.primary }));
  return { country, pack: serving.pack, recordsOnly: serving.recordsOnly, organizationChoosesPrimary: serving.port.organizationChoosesPrimary, schemes, serving };
}

/** The identifier schemes offered for a country (default: the Organization's default country), for the forms. */
export const identifierSchemes = defineQuery('people.identifierSchemes', async (ctx, input: { country?: string | null }): Promise<SchemesView> => {
  const country = input.country ? input.country.trim().toUpperCase() : await defaultCountry(ctx);
  const found = await schemesFor(ctx, country, personToday(ctx));
  return { country: found.country, pack: found.pack, recordsOnly: found.recordsOnly, organizationChoosesPrimary: found.organizationChoosesPrimary, schemes: found.schemes };
});
