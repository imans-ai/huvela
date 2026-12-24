/**
 * Operation group `identity/persons`'s part of the `people` area's demo: every Person of the
 * story's cast, created through the group's own write path with the ids the story derives from its
 * keys, so that links, Grants and cases seeded by kernel modules already point at them. Among them
 * the person with a social name, the pair of merge candidates (a similar name and the same birth
 * date) and the candidate with no relationship.
 *
 * Identifiers come from the story's generator (check-digit-valid CPFs, NIFs): each is recorded
 * under the scheme of the same code when the pack of its issuing country declares one, else under
 * the free-text tax identifier of the `generic` implementation, which the demo makes the primary
 * and unique scheme. The Person Code is switched on, so every Person shows one.
 */
import type { DemoStory } from '../../../../demo';
import type { CommandContext } from '../../../../kernel/http';
import { identityFor } from './identity';
import type { IdentifierInput } from './identifiers';
import { personToday } from './kinds';
import { insertPerson } from './persons';
import { personCodeSetting, primarySchemeSetting, storeSetting } from './settings';

/** The country that issues each of the story's identifier schemes. */
const ISSUER = { cpf: 'BR', cnpj: 'BR', nif: 'PT' } as const;
const FALLBACK_SCHEME = 'tax_id';

function identifierOf(ctx: CommandContext, scheme: keyof typeof ISSUER, value: string): IdentifierInput {
  const issuingCountry = ISSUER[scheme];
  const declared = identityFor(issuingCountry, personToday(ctx)).port.schemes.some(item => item.code === scheme);
  return { scheme: declared ? scheme : FALLBACK_SCHEME, issuingCountry, value, source: 'document', verified: true };
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    await storeSetting(ctx, personCodeSetting, true);
    await storeSetting(ctx, primarySchemeSetting, FALLBACK_SCHEME);
    for (const person of story.persons) {
      const civil = person.civilName;
      const social = person.socialName;
      await insertPerson(ctx, {
        id: person.id,
        civilIdentity: {
          legalName: `${civil.given} ${civil.family}`,
          givenNames: civil.given,
          familyNames: civil.family,
          socialName: social ? `${social.given} ${social.family}` : null,
          socialGivenNames: social?.given ?? null,
          socialFamilyNames: social?.family ?? null,
          nationalities: [person.nationality],
          birthDate: person.birthDate,
          from: person.birthDate,
        },
        identifiers: person.identifiers.map(identifier => identifierOf(ctx, identifier.scheme, identifier.value)),
      });
    }
  },
};
