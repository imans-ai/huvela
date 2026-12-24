/**
 * The `structure` kernel module's facts in the shared demo story: the group's three Legal Entities,
 * their four Establishments (São Paulo and Manaus in two Brazilian time zones, Curitiba, and Lisbon
 * on the `generic` pack) and five Work Locations, created through the entry point with the story's
 * deterministic ids. Read by `server/demo/seeds.ts`; never in the production bundle.
 */
import type { DemoSeed } from '../../demo';
import { type IdentifierUse, identifierKinds } from '../country';
import { createEstablishment, createLegalEntity, createWorkLocation } from '.';

/** The story's identifier scheme when the country's pack knows it; otherwise the pack's default kind. */
function kindOf(holder: { country: string }, use: IdentifierUse, scheme: string): string | null {
  return identifierKinds(holder, use).some(kind => kind.code === scheme) ? scheme : null;
}

export const demo: DemoSeed = {
  dependsOn: [],
  async seed(ctx, story) {
    const countries = new Map<string, string>();
    for (const entity of story.legalEntities) {
      countries.set(entity.id, entity.country);
      await createLegalEntity(ctx, {
        id: entity.id,
        country: entity.country,
        taxIdKind: kindOf(entity, 'legal_entity', entity.taxId.scheme),
        taxId: entity.taxId.value,
        legalName: entity.legalName,
        tradeName: entity.tradeName,
        currency: entity.currency,
        timeZone: entity.timeZone,
      });
    }
    for (const place of story.establishments) {
      const country = countries.get(place.legalEntityId)!;
      await createEstablishment(ctx, {
        id: place.id,
        legalEntityId: place.legalEntityId,
        registrationKind: kindOf({ country }, 'establishment', place.taxId.scheme),
        registrationNumber: place.taxId.value,
        headOffice: place.headOffice,
        openedOn: place.opened,
        name: place.name,
        address: {
          street: place.address.street,
          number: place.address.number,
          complement: null,
          district: place.address.district,
          city: place.address.city,
          postalCode: place.address.postalCode,
        },
        subdivision: place.address.subdivision,
        timeZone: place.timeZone,
      });
    }
    for (const location of story.workLocations) {
      await createWorkLocation(ctx, { id: location.id, establishmentId: location.establishmentId, kind: location.kind, name: location.name });
    }
  },
};
