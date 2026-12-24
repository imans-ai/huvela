/**
 * Operation group `identity/personal-data`'s part of the `people` area's demo, written through the
 * group's own write path (`recordChange`; the demo runs without a Grant, as the persons and
 * relationships parts do):
 *
 * - for everyone with a relationship: the personal e-mail and phone of the story (`.example`
 *   addresses, area code `00`), a residential address on an invented street in the city of their
 *   Establishment, and one emergency contact with an invented name and phone;
 * - a few published opt-in fields (pronouns, about, languages) and a preferred name;
 * - Personal Data Change Requests in several states: the named case's address change waiting in
 *   the queue, the employee persona's address change waiting with the proof of address the
 *   documents demo stored, a personal e-mail change refused with its reason, and an applied phone
 *   change of the employee persona;
 * - the residence permit of the Brazilian national in Lisbon, expiring in twenty days.
 *
 * Most people publish an illustrated portrait. Text a person or HR would have typed is in Brazilian Portuguese (European
 * Portuguese for the Lisbon entity).
 */
import { deflateSync } from 'node:zlib';
import type { DemoEstablishment, DemoPerson, DemoStory } from '../../../../demo';
import { storeAttachedDocument } from '../../../../kernel/documents';
import type { CommandContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { relationshipsOf } from '../../relationships/core/reads';
import { recordChange } from './changes';
import { demoPortrait } from './domain/demo-portrait';
import { FIELD_GROUP_RULES, type FieldGroup } from './domain/policy';
import { PROFILE_PHOTO_TYPE, profilePhotoKind } from './kinds';
import { type PersonServing, servingOf } from './serving';
import { revisionOf, setProfilePhoto } from './stores';
import type { EmergencyRelation } from './vocabulary';

const STREETS: Readonly<Record<string, readonly string[]>> = {
  BR: ['Rua das Acácias Imaginárias', 'Avenida dos Ipês Fictícios', 'Rua do Jequitibá Inventado', 'Travessa das Palmeiras Sonhadas', 'Alameda dos Sabiás Imaginários', 'Rua da Paineira Inventada'],
  PT: ['Rua das Amoreiras Inventadas', 'Travessa do Alecrim Fictício', 'Calçada dos Jacarandás Imaginários'],
};
const CONTACT_NAMES = ['Marcos', 'Lúcia', 'Paulo', 'Cristina', 'Roberto', 'Sandra', 'Jorge', 'Teresa'];
const RELATIONS: readonly EmergencyRelation[] = ['spouse', 'parent', 'sibling', 'partner', 'friend', 'child'];

interface Seeding {
  readonly ctx: CommandContext;
  readonly person: DemoPerson;
  readonly serving: PersonServing;
  readonly from: LocalDate;
}

const lastWord = (text: string) => text.split(' ').at(-1)!;

/** An HR record of the initial data, applied without a notice to the person. */
async function initial(seeding: Seeding, group: FieldGroup, values: Record<string, unknown>, from: LocalDate = seeding.from): Promise<void> {
  await recordChange(seeding.ctx, {
    personId: seeding.person.id,
    group,
    values,
    kind: 'change',
    effectiveDate: from,
    evidence: [],
    note: 'Carga inicial da ficha de admissão',
    bySelf: false,
    requesterPersonId: null,
    route: 'apply',
    policy: FIELD_GROUP_RULES[group].defaultPolicy,
    expectedRevision: await revisionOf(seeding.ctx, seeding.person.id, group),
    serving: seeding.serving,
    quiet: true,
  });
}

/** A change by the person themself: applied, waiting for a decision, or refused with the decider's reason. */
async function byThePerson(seeding: Seeding, input: { id: Id; group: FieldGroup; values: Record<string, unknown>; note: string | null; evidence?: readonly Id[]; route: 'apply' | 'request'; refused?: string }): Promise<void> {
  await recordChange(seeding.ctx, {
    id: input.id,
    personId: seeding.person.id,
    group: input.group,
    values: input.values,
    kind: 'change',
    effectiveDate: seeding.ctx.clock.now().slice(0, 10) as LocalDate,
    evidence: input.evidence ?? [],
    note: input.note,
    bySelf: true,
    requesterPersonId: seeding.person.id,
    route: input.route,
    policy: FIELD_GROUP_RULES[input.group].defaultPolicy,
    expectedRevision: await revisionOf(seeding.ctx, seeding.person.id, input.group),
    serving: seeding.serving,
    ...(input.refused ? { decided: { state: 'rejected' as const, comment: input.refused } } : {}),
  });
}

function addressIn(establishment: DemoEstablishment, index: number) {
  const streets = STREETS[establishment.address.country] ?? STREETS.BR!;
  return {
    type: 'residential',
    line1: `${streets[index % streets.length]}, ${10 + ((index * 37) % 890)}`,
    district: establishment.address.district,
    city: establishment.address.city,
    region: establishment.address.subdivision,
    postalCode: establishment.address.postalCode,
    country: establishment.address.country,
  };
}

/** Fictional phone numbers by the country of the story's Establishment (fixture data, like `STREETS`). */
const EMERGENCY_PHONES: Record<string, (sequence: string) => string> = {
  BR: sequence => `+55 00 98000-${sequence}`,
  PT: sequence => `+351 000 100 ${sequence.slice(1)}`,
};

function emergencyPhone(country: string, index: number): string {
  const sequence = String(index + 1).padStart(4, '0');
  return (EMERGENCY_PHONES[country] ?? EMERGENCY_PHONES.BR!)(sequence);
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const today = LocalDate.parse(ctx.clock.now().slice(0, 10));
    const restricted = story.relationship(story.cases.visibilityRestriction).personId;
    const seeded = new Map<Id, Seeding>();
    let index = 0;
    const photoEntityByPerson = new Map(story.relationships.map(relationship => [relationship.personId, relationship.legalEntityId]));
    for (const [castIndex, person] of story.persons.entries()) {
      if (castIndex % 5 !== 4 && person.id !== restricted) {
        const { documentId } = await storeAttachedDocument(ctx, {
          type: PROFILE_PHOTO_TYPE,
          subject: { kind: profilePhotoKind, id: person.id },
          anchors: { personId: person.id, relationshipId: null, legalEntityId: photoEntityByPerson.get(person.id) ?? story.legalEntities[0]!.id },
          file: { name: 'profile-photo.png', bytes: demoPortrait(person.key, deflateSync) },
        });
        await setProfilePhoto(ctx, person.id, documentId);
      }
      const relationships = (await relationshipsOf(ctx, { personId: person.id })).filter(item => item.recordState === 'confirmed');
      if (relationships.length === 0) continue;
      const first = story.relationships.find(item => item.id === relationships[0]!.id);
      const establishment = first ? story.establishments.find(item => item.id === first.establishmentId) : undefined;
      if (!establishment) continue;
      const from = LocalDate.min(relationships[0]!.start, today);
      const seeding: Seeding = { ctx, person, serving: await servingOf(ctx, person.id, today), from };
      seeded.set(person.id, seeding);
      await initial(seeding, 'personal_email', { personalEmail: person.personalEmail });
      await initial(seeding, 'personal_phone', { personalPhone: person.personalPhone });
      await initial(seeding, 'address', addressIn(establishment, index));
      await initial(seeding, 'emergency_contacts', {
        contacts: [{
          name: `${CONTACT_NAMES[index % CONTACT_NAMES.length]} ${lastWord(person.civilName.family)}`,
          relation: RELATIONS[index % RELATIONS.length],
          phone: emergencyPhone(establishment.address.country, index),
        }],
      });
      index += 1;
    }

    const of = (key: string) => seeded.get(story.relationship(key).personId);
    const social = seeded.get(story.person(story.cases.socialName).id);
    if (social) {
      await initial(social, 'pronouns', { pronouns: 'ela/dela' });
      await initial(social, 'profile', { about: 'Desenvolvedora, curto acessibilidade e trilhas de bicicleta.', publication: { pronouns: true, about: true } });
    }
    const europe = of('relationship:europe-manager');
    if (europe) await initial(europe, 'profile', { languages: [{ code: 'pt', level: 'native' }, { code: 'en', level: 'advanced' }, { code: 'fr', level: 'intermediate' }], publication: { languages: true } });
    const hr = seeded.get(story.persona('hr_generalist').personId);
    if (hr) {
      await initial(hr, 'preferred_name', { preferredName: 'Bruno' });
      await initial(hr, 'profile', { about: 'Analista de RH. Fale comigo sobre admissões e documentos.', publication: { about: true, personalPhone: true } });
    }

    const waiting = of(story.cases.addressChangeSubmitted);
    if (waiting) {
      const city = waiting.serving.anchor ? story.establishments.find(item => item.legalEntityId === waiting.serving.anchor!.legalEntityId) : undefined;
      await byThePerson(waiting, {
        id: story.id('people-personal-data:request:address-submitted'),
        group: 'address',
        values: { ...addressIn(city ?? story.establishments[0]!, 41), line1: 'Rua do Jequitibá Inventado, 715' },
        note: 'Mudei para um apartamento mais perto do armazém.',
        route: 'request',
      });
    }
    const employee = seeded.get(story.persona('employee').personId);
    if (employee) {
      await byThePerson(employee, {
        id: story.id('people-personal-data:request:employee-phone'),
        group: 'personal_phone',
        values: { otherPhone: '+55 00 98000-9001' },
        note: null,
        route: 'apply',
      });
      const establishment = story.establishments.find(item => item.legalEntityId === employee.serving.anchor?.legalEntityId) ?? story.establishments[0]!;
      await byThePerson(employee, {
        id: story.id('people-personal-data:request:employee-address'),
        group: 'address',
        values: { ...addressIn(establishment, 7), line1: 'Avenida dos Ipês Fictícios, 1020' },
        note: 'Segue o comprovante de residência do novo endereço.',
        evidence: [story.id('documents:employee:address')],
        route: 'request',
      });
    }
    const refused = of('relationship:finance-assistant');
    if (refused) {
      await byThePerson(refused, {
        id: story.id('people-personal-data:request:email-refused'),
        group: 'personal_email',
        values: { personalEmail: 'financeiro.taruvel@mail.example' },
        note: null,
        route: 'request',
        refused: 'Este endereço é uma caixa compartilhada do setor. Informe um e-mail pessoal.',
      });
    }
    const abroad = of(story.cases.residencePermitExpiring);
    if (abroad) {
      await initial(abroad, 'immigration', {
        status: 'temporary_residence',
        permitNumber: 'AR-00-123456',
        country: 'PT',
        validFrom: LocalDate.addDays(abroad.from, -30),
        validTo: LocalDate.addDays(today, 20),
      });
    }
  },
};
