/**
 * Composition registration of operation group `hiring` of the `journeys` area: its subject kinds
 * and capabilities; the people area's Collection Sections (personal contact, home address, an
 * emergency contact; no Quota Eligibility here), each applied through
 * `people.changePersonalData` when HR accepts it; the Hiring Document Kit's items (the employment
 * contract, the internship agreement signed by the school on paper); the hand-over from the people
 * area's new-person page; the confirmation check of the sections and the completeness purpose
 * `start`; the Notification type; and the reactions that keep a case in step with its relationship
 * when it is confirmed or cancelled from the Employment tab. Run at boot by
 * `server/composition/journeys.ts`, in the group order.
 *
 * `recruitingHandover` (the `recruiting.handover` seam, ADR 0075) is exported by the area's entry
 * point; recruiting wires it to its port from its own composition file.
 */
import {
  hiringConfirmationCheck, hiringNotificationTypes, onRelationshipCancelled, onRelationshipConfirmed, openHiringFromPeople, openOffboardingFromPeople, registerHiring,
  startPurpose,
} from '../../areas/journeys';
import { type CollectionOnFile, type CollectionSubject, registerCollectionSection, registerKitItem } from '../../areas/journeys/ports';
import { changePersonalData, personalData, relationshipCancelled, relationshipConfirmed } from '../../areas/people';
import type { PersonalDataView } from '../../areas/people';
import { registerCompletenessPurpose, registerConfirmationCheck, registerJourneyHandover } from '../../areas/people/ports';
import { HuvelaError } from '../../kernel/errors';
import type { CommandContext, OperationContext } from '../../kernel/http';
import { registerNotificationType } from '../../kernel/notifications';
import { subscribe } from '../../kernel/outbox';
import { registerPortImplementation } from '../../kernel/country';
import { brHiring } from '../../packs/br/journeys/hiring';
import { genericHiring } from '../../packs/generic/journeys/hiring';
import { register as registerAnalytics } from './analytics';

const SECTION_KEY = 'huvela.journeys.hiring.sections';
/** The people area's emergency relations (its `EMERGENCY_RELATIONS`); it checks them again when the section is applied. */
const RELATIONS = ['spouse', 'partner', 'parent', 'child', 'sibling', 'relative', 'friend', 'other'] as const;
const NOTE = 'Seção aceita na revisão da admissão.';

type Values = Readonly<Record<string, string | null>>;

/** The Person's data as HR reads it; nothing for a reader who may not see it (the hire, before review). */
async function readPerson(ctx: OperationContext, subject: CollectionSubject): Promise<PersonalDataView | null> {
  try {
    return await personalData(ctx, { personId: subject.personId });
  }
  catch (error) {
    if (error instanceof HuvelaError) return null;
    throw error;
  }
}

const NOTHING: CollectionOnFile = { values: {}, onFile: false };

async function change(ctx: CommandContext, subject: CollectionSubject, group: 'personal_email' | 'personal_phone' | 'address' | 'emergency_contacts', values: Readonly<Record<string, unknown>>): Promise<void> {
  const view = await personalData(ctx, { personId: subject.personId });
  const revision = view.groups.find(item => item.group === group)?.revision ?? '';
  await changePersonalData(ctx, { personId: subject.personId, group, values, expectedRevision: revision, note: NOTE });
}

const present = (value: string | null | undefined): value is string => typeof value === 'string' && value !== '';

export function register(): void {
  registerAnalytics();
  registerPortImplementation(brHiring, genericHiring);
  registerHiring();
  registerConfirmationCheck(hiringConfirmationCheck);
  registerCompletenessPurpose(startPurpose);
  for (const type of hiringNotificationTypes) registerNotificationType(type);
  // One hand-over at a time: the termination step's part is the offboarding group's.
  registerJourneyHandover({ id: 'journeys', openHiring: openHiringFromPeople, openOffboarding: openOffboardingFromPeople });

  registerCollectionSection({
    key: 'people.contact',
    owner: 'people',
    labelKey: `${SECTION_KEY}.contact`,
    order: 10,
    dataClass: 'personal_identity',
    fields: [
      { key: 'personalEmail', labelKey: `${SECTION_KEY}.fields.personal_email`, type: 'email', required: true, max: 254 },
      { key: 'personalPhone', labelKey: `${SECTION_KEY}.fields.personal_phone`, type: 'phone', required: true, max: 40 },
    ],
    async load(ctx, subject) {
      const contact = (await readPerson(ctx, subject))?.contact;
      if (!contact) return NOTHING;
      return { values: { personalEmail: contact.personalEmail, personalPhone: contact.personalPhone }, onFile: present(contact.personalEmail) && present(contact.personalPhone) };
    },
    async accept(ctx, input) {
      const values: Values = input.values;
      if (present(values.personalEmail)) await change(ctx, input, 'personal_email', { personalEmail: values.personalEmail });
      if (present(values.personalPhone)) await change(ctx, input, 'personal_phone', { personalPhone: values.personalPhone });
    },
  });

  registerCollectionSection({
    key: 'people.address',
    owner: 'people',
    labelKey: `${SECTION_KEY}.address`,
    order: 20,
    dataClass: 'personal_identity',
    fields: [
      { key: 'line1', labelKey: `${SECTION_KEY}.fields.line1`, type: 'text', required: true, max: 200 },
      { key: 'line2', labelKey: `${SECTION_KEY}.fields.line2`, type: 'text', required: false, max: 200 },
      { key: 'district', labelKey: `${SECTION_KEY}.fields.district`, type: 'text', required: false, max: 120 },
      { key: 'city', labelKey: `${SECTION_KEY}.fields.city`, type: 'text', required: true, max: 120 },
      { key: 'region', labelKey: `${SECTION_KEY}.fields.region`, type: 'text', required: false, max: 120 },
      { key: 'postalCode', labelKey: `${SECTION_KEY}.fields.postal_code`, type: 'text', required: false, max: 20 },
      { key: 'country', labelKey: `${SECTION_KEY}.fields.country`, type: 'country', required: true, max: 2 },
    ],
    async load(ctx, subject) {
      const address = (await readPerson(ctx, subject))?.addresses?.find(item => item.type === 'residential');
      if (!address) return NOTHING;
      const { line1, line2, district, city, region, postalCode, country } = address;
      return { values: { line1, line2, district, city, region, postalCode, country }, onFile: true };
    },
    async accept(ctx, input) {
      const { line1, line2, district, city, region, postalCode, country } = input.values;
      await change(ctx, input, 'address', { type: 'residential', line1, line2, district, city, region, postalCode, country });
    },
  });

  registerCollectionSection({
    key: 'people.emergency_contact',
    owner: 'people',
    labelKey: `${SECTION_KEY}.emergency_contact`,
    order: 30,
    dataClass: 'personal_identity',
    kinds: ['employee', 'intern', 'officer'],
    fields: [
      { key: 'name', labelKey: `${SECTION_KEY}.fields.contact_name`, type: 'text', required: true, max: 200 },
      { key: 'relation', labelKey: `${SECTION_KEY}.fields.relation`, type: 'choice', required: true, options: RELATIONS },
      { key: 'phone', labelKey: `${SECTION_KEY}.fields.contact_phone`, type: 'phone', required: true, max: 40 },
    ],
    async load(ctx, subject) {
      const contacts = (await readPerson(ctx, subject))?.emergencyContacts ?? [];
      const [first] = contacts;
      if (!first) return NOTHING;
      return { values: { name: first.name, relation: first.relation, phone: first.phone }, onFile: true };
    },
    async accept(ctx, input) {
      const view = await personalData(ctx, { personId: input.personId });
      const kept = (view.emergencyContacts ?? []).map(item => ({ name: item.name, relation: item.relation, phone: item.phone, otherPhone: item.otherPhone }));
      const added = { name: input.values.name, relation: input.values.relation, phone: input.values.phone };
      await change(ctx, input, 'emergency_contacts', { contacts: [...kept, added].slice(-5) });
    },
  });

  registerKitItem({
    key: 'journeys.employment_contract',
    owner: 'journeys',
    labelKey: 'huvela.journeys.hiring.kit.items.employment_contract',
    journeyKind: 'onboarding',
    documentType: 'employment_contract',
    kinds: ['employee', 'officer'],
  });
  registerKitItem({
    key: 'journeys.internship_agreement',
    owner: 'journeys',
    labelKey: 'huvela.journeys.hiring.kit.items.internship_agreement',
    journeyKind: 'onboarding',
    documentType: 'internship_agreement',
    kinds: ['intern'],
    externalSigners: ['school'],
  });

  subscribe(relationshipConfirmed, {
    name: 'journeys.hiringOnConfirm',
    handle: async (ctx, event) => onRelationshipConfirmed(ctx, event.data.relationshipId),
  });
  subscribe(relationshipCancelled, {
    name: 'journeys.hiringOnCancel',
    handle: async (ctx, event) => onRelationshipCancelled(ctx, event.data.relationshipId),
  });
}
