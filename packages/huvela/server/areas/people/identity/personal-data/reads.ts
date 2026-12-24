/**
 * Reading a Person's personal data: every field group with the policy that applies to it, its
 * revision, whether the reader may see it and the request waiting on it, plus the values of each
 * storage group the reader's rule lets through.
 *
 * - `personalData(ctx, { personId })` for staff (the Person Record), under `huvela.people.view`.
 * - `myPersonalData(ctx, {})` for the person themself (For me › My record), under the self rule;
 *   it adds their relationships and their requests.
 *
 * The civil identity is read here too (names, marital status, education, nationality, sex, birth),
 * because the person sees and asks to change it on the same page; staff change it on the Personal
 * tab of `identity/persons`. No name of another purpose than the person's own is ever a civil name
 * a social name hides.
 */
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { linkedPersonOf } from '../../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { getLegalEntity } from '../../../../kernel/structure';
import { type Instant, LocalDate } from '../../../../kernel/time';
import { relationshipsOf } from '../../relationships/core/reads';
import { civilIdentityOn } from '../persons/civil-identity';
import { personToday } from '../persons/kinds';
import { findPerson } from '../persons/person-rows';
import { peopleCivilIdentity, peoplePerson } from '../persons/schema';
import { type Reader, readAbout } from './about';
import { type StoredPackData, missingPackFields, requiredPackFields } from './domain/pack-data';
import { FIELD_GROUPS, FIELD_GROUP_RULES, type FieldGroup, type GroupClass, type Policy } from './domain/policy';
import { notFound, refuse } from './errors';
import { policyOf } from './policies';
import { type ChangeRequestView, requestsAbout } from './request-views';
import { peopleAddress, peopleContact, peopleEmergencyContact, peopleImmigration, peopleProfile } from './schema';
import { servingOf } from './serving';
import { revisionOf } from './stores';
import type { AddressType, EmergencyRelation, ImmigrationStatus, Language, ProfileLink, Publication } from './vocabulary';
import { IMMIGRATION_LEAD_DAYS } from './work';

export interface FieldGroupView {
  readonly group: FieldGroup;
  readonly dataClass: GroupClass;
  readonly policy: Policy;
  readonly evidenceRequired: boolean;
  /** Send it with a change or a request of this group. */
  readonly revision: string;
  /** The reader may not see this group's values. */
  readonly hidden: boolean;
  /** The request about this group still waiting on a decision or on the requester. */
  readonly pending: ChangeRequestView | null;
}

export interface ProfileView {
  readonly preferredName: string | null;
  readonly pronouns: string | null;
  readonly about: string | null;
  readonly languages: readonly Language[];
  readonly links: readonly ProfileLink[];
  readonly hasPhoto: boolean;
  readonly publication: Publication;
}

export interface ContactView {
  readonly personalEmail: string | null;
  readonly personalPhone: string | null;
  readonly otherPhone: string | null;
  readonly since: LocalDate | null;
}

export interface AddressView {
  readonly type: AddressType;
  readonly line1: string;
  readonly line2: string | null;
  readonly district: string | null;
  readonly city: string;
  readonly region: string | null;
  readonly postalCode: string | null;
  readonly country: string;
  readonly since: LocalDate;
  /** A later address already recorded for this type. */
  readonly next: { readonly from: LocalDate; readonly city: string } | null;
  readonly packData: StoredPackData;
}

export interface EmergencyContactView {
  readonly position: number;
  readonly name: string;
  readonly relation: EmergencyRelation;
  readonly phone: string;
  readonly otherPhone: string | null;
}

export interface ImmigrationView {
  readonly status: ImmigrationStatus;
  readonly permitNumber: string | null;
  readonly country: string;
  readonly validFrom: LocalDate;
  readonly validTo: LocalDate | null;
  /** `expiring` within the lead time, `expired` after the last day. */
  readonly expiry: 'valid' | 'expiring' | 'expired';
  readonly hasDocument: boolean;
}

export interface CivilView {
  readonly legalName: string;
  readonly givenNames: string | null;
  readonly familyNames: string | null;
  readonly socialName: string | null;
  readonly sex: 'female' | 'male' | 'unspecified' | null;
  readonly maritalStatus: string | null;
  readonly educationLevel: string | null;
  readonly nationalities: readonly string[];
  readonly birthDate: LocalDate | null;
  readonly birthPlace: string | null;
  readonly birthCountry: string | null;
}

export interface PersonalDataView {
  readonly personId: Id;
  readonly on: LocalDate;
  readonly groups: readonly FieldGroupView[];
  /** `null` when hidden from the reader. */
  readonly profile: ProfileView | null;
  readonly contact: ContactView | null;
  readonly addresses: readonly AddressView[] | null;
  readonly emergencyContacts: readonly EmergencyContactView[] | null;
  readonly immigration: readonly ImmigrationView[] | null;
  readonly civil: CivilView | null;
  /** Pack fields the packs of the Person's relationships require and a group lacks, as `[group, pack, field]`. */
  readonly missingPackFields: readonly (readonly [string, string, string])[];
  /** Every change and request, newest first (at most fifty). */
  readonly requests: readonly ChangeRequestView[];
}

interface Row { readonly id: Id; readonly [field: string]: unknown }

const present = (rows: readonly { accessHidden: readonly string[] }[], field: string) => rows.length > 0 && !rows[0]!.accessHidden.includes(field);

async function readProfile(ctx: OperationContext, reader: Reader, personId: Id): Promise<ProfileView | null> {
  const rows = await readAbout<Row>(ctx, reader, {
    personId,
    tables: peopleProfile,
    query: ({ where, access }) => ctx.tx.select({
      id: peoplePerson.id,
      preferredName: peopleProfile.preferredName,
      pronouns: peopleProfile.pronouns,
      about: peopleProfile.about,
      languages: peopleProfile.languages,
      links: peopleProfile.links,
      photoDocumentId: peopleProfile.photoDocumentId,
      publication: peopleProfile.publication,
      ...access,
    }).from(peoplePerson)
      .leftJoin(peopleProfile, and(eq(peopleProfile.organizationId, peoplePerson.organizationId), eq(peopleProfile.personId, peoplePerson.id)))
      .where(where) as unknown as Promise<Row[]>,
  });
  if (!present(rows, 'publication')) return null;
  const row = rows[0]!;
  return {
    preferredName: (row.preferredName ?? null) as string | null,
    pronouns: (row.pronouns ?? null) as string | null,
    about: (row.about ?? null) as string | null,
    languages: (row.languages ?? []) as Language[],
    links: (row.links ?? []) as ProfileLink[],
    hasPhoto: row.photoDocumentId != null,
    publication: { pronouns: false, birthday: false, personalPhone: false, about: false, languages: false, links: false, photo: false, ...(row.publication as Publication | null) },
  };
}

async function readContact(ctx: OperationContext, reader: Reader, personId: Id, on: LocalDate): Promise<ContactView | null> {
  const rows = await readAbout<Row>(ctx, reader, {
    personId,
    tables: peopleContact,
    query: ({ where, access }) => ctx.tx.select({
      id: peoplePerson.id,
      since: peopleContact.validFrom,
      personalEmail: peopleContact.personalEmail,
      personalPhone: peopleContact.personalPhone,
      otherPhone: peopleContact.otherPhone,
      ...access,
    }).from(peoplePerson)
      .leftJoin(peopleContact, and(
        eq(peopleContact.organizationId, peoplePerson.organizationId),
        eq(peopleContact.subjectId, peoplePerson.id),
        isNull(peopleContact.supersededAt),
        sql`${peopleContact.validFrom} <= ${on}`,
        sql`(${peopleContact.validTo} is null or ${peopleContact.validTo} > ${on})`,
      ))
      .where(where) as unknown as Promise<Row[]>,
  });
  if (!present(rows, 'personalEmail')) return null;
  const row = rows[0]!;
  return {
    personalEmail: (row.personalEmail ?? null) as string | null,
    personalPhone: (row.personalPhone ?? null) as string | null,
    otherPhone: (row.otherPhone ?? null) as string | null,
    since: (row.since ?? null) as LocalDate | null,
  };
}

async function readAddresses(ctx: OperationContext, reader: Reader, personId: Id, on: LocalDate): Promise<AddressView[] | null> {
  const rows = await readAbout<Row>(ctx, reader, {
    personId,
    tables: peopleAddress,
    query: ({ where, access }) => ctx.tx.select({
      id: peoplePerson.id,
      type: peopleAddress.addressType,
      from: peopleAddress.validFrom,
      to: peopleAddress.validTo,
      line1: peopleAddress.line1,
      line2: peopleAddress.line2,
      district: peopleAddress.district,
      city: peopleAddress.city,
      region: peopleAddress.region,
      postalCode: peopleAddress.postalCode,
      country: peopleAddress.country,
      packData: peopleAddress.packData,
      ...access,
    }).from(peoplePerson)
      .leftJoin(peopleAddress, and(
        eq(peopleAddress.organizationId, peoplePerson.organizationId),
        eq(peopleAddress.personId, peoplePerson.id),
        isNull(peopleAddress.supersededAt),
        sql`(${peopleAddress.validTo} is null or ${peopleAddress.validTo} > ${on})`,
      ))
      .where(where)
      .orderBy(asc(peopleAddress.addressType), asc(peopleAddress.validFrom)) as unknown as Promise<Row[]>,
  });
  if (!present(rows, 'line1')) return null;
  const out: AddressView[] = [];
  for (const type of ['residential', 'correspondence'] as const) {
    const own = rows.filter(row => row.type === type);
    const current = own.find(row => LocalDate.compare(row.from as LocalDate, on) <= 0);
    const upcoming = own.find(row => LocalDate.compare(row.from as LocalDate, on) > 0);
    const shown = current ?? upcoming;
    if (!shown) continue;
    out.push({
      type,
      line1: shown.line1 as string,
      line2: (shown.line2 ?? null) as string | null,
      district: (shown.district ?? null) as string | null,
      city: shown.city as string,
      region: (shown.region ?? null) as string | null,
      postalCode: (shown.postalCode ?? null) as string | null,
      country: shown.country as string,
      since: shown.from as LocalDate,
      next: current && upcoming ? { from: upcoming.from as LocalDate, city: upcoming.city as string } : null,
      packData: (shown.packData ?? {}) as StoredPackData,
    });
  }
  return out;
}

async function readEmergencyContacts(ctx: OperationContext, reader: Reader, personId: Id): Promise<EmergencyContactView[] | null> {
  const rows = await readAbout<Row>(ctx, reader, {
    personId,
    tables: peopleEmergencyContact,
    query: ({ where, access }) => ctx.tx.select({
      id: peoplePerson.id,
      position: peopleEmergencyContact.position,
      name: peopleEmergencyContact.name,
      relation: peopleEmergencyContact.relation,
      phone: peopleEmergencyContact.phone,
      otherPhone: peopleEmergencyContact.otherPhone,
      ...access,
    }).from(peoplePerson)
      .leftJoin(peopleEmergencyContact, and(eq(peopleEmergencyContact.organizationId, peoplePerson.organizationId), eq(peopleEmergencyContact.personId, peoplePerson.id)))
      .where(where)
      .orderBy(asc(peopleEmergencyContact.position)) as unknown as Promise<Row[]>,
  });
  if (!present(rows, 'name')) return null;
  return rows.filter(row => row.position != null).map(row => ({
    position: row.position as number,
    name: row.name as string,
    relation: row.relation as EmergencyRelation,
    phone: row.phone as string,
    otherPhone: (row.otherPhone ?? null) as string | null,
  }));
}

async function readImmigration(ctx: OperationContext, reader: Reader, personId: Id, on: LocalDate): Promise<ImmigrationView[] | null> {
  const rows = await readAbout<Row>(ctx, reader, {
    personId,
    tables: peopleImmigration,
    query: ({ where, access }) => ctx.tx.select({
      id: peoplePerson.id,
      status: peopleImmigration.status,
      permitNumber: peopleImmigration.permitNumber,
      country: peopleImmigration.country,
      validFrom: peopleImmigration.validFrom,
      validTo: peopleImmigration.validTo,
      documentId: peopleImmigration.documentId,
      ...access,
    }).from(peoplePerson)
      .leftJoin(peopleImmigration, and(eq(peopleImmigration.organizationId, peoplePerson.organizationId), eq(peopleImmigration.personId, peoplePerson.id), isNull(peopleImmigration.replacedAt)))
      .where(where)
      .orderBy(desc(peopleImmigration.validFrom)) as unknown as Promise<Row[]>,
  });
  if (!present(rows, 'status')) return null;
  const soon = LocalDate.addDays(on, IMMIGRATION_LEAD_DAYS);
  return rows.filter(row => row.status != null).map((row) => {
    const validTo = (row.validTo ?? null) as LocalDate | null;
    const expiry = validTo === null ? 'valid' : LocalDate.compare(validTo, on) < 0 ? 'expired' : LocalDate.compare(validTo, soon) <= 0 ? 'expiring' : 'valid';
    return {
      status: row.status as ImmigrationStatus,
      permitNumber: (row.permitNumber ?? null) as string | null,
      country: row.country as string,
      validFrom: row.validFrom as LocalDate,
      validTo,
      expiry,
      hasDocument: row.documentId != null,
    };
  });
}

async function readCivil(ctx: OperationContext, reader: Reader, personId: Id, on: LocalDate): Promise<CivilView | null> {
  const rows = await readAbout<Row>(ctx, reader, {
    personId,
    tables: peopleCivilIdentity,
    query: ({ where, access }) => ctx.tx.select({
      id: peoplePerson.id,
      legalName: peopleCivilIdentity.legalName,
      givenNames: peopleCivilIdentity.givenNames,
      familyNames: peopleCivilIdentity.familyNames,
      socialName: peopleCivilIdentity.socialName,
      sex: peopleCivilIdentity.sex,
      maritalStatus: peopleCivilIdentity.maritalStatus,
      educationLevel: peopleCivilIdentity.educationLevel,
      nationalities: peopleCivilIdentity.nationalities,
      birthDate: peopleCivilIdentity.birthDate,
      birthPlace: peopleCivilIdentity.birthPlace,
      birthCountry: peopleCivilIdentity.birthCountry,
      ...access,
    }).from(peoplePerson)
      .leftJoin(peopleCivilIdentity, civilIdentityOn(on))
      .where(where) as unknown as Promise<Row[]>,
  });
  if (!present(rows, 'legalName') || rows[0]!.legalName == null) return null;
  const row = rows[0]!;
  return {
    legalName: row.legalName as string,
    givenNames: (row.givenNames ?? null) as string | null,
    familyNames: (row.familyNames ?? null) as string | null,
    socialName: (row.socialName ?? null) as string | null,
    sex: (row.sex ?? null) as CivilView['sex'],
    maritalStatus: (row.maritalStatus ?? null) as string | null,
    educationLevel: (row.educationLevel ?? null) as string | null,
    nationalities: (row.nationalities ?? []) as string[],
    birthDate: (row.birthDate ?? null) as LocalDate | null,
    birthPlace: (row.birthPlace ?? null) as string | null,
    birthCountry: (row.birthCountry ?? null) as string | null,
  };
}

/** The whole view for a reader; a Person the reader does not reach at all is `null`. */
async function viewFor(ctx: OperationContext, reader: Reader, personId: Id): Promise<PersonalDataView | null> {
  const on = personToday(ctx);
  const profile = await readProfile(ctx, reader, personId);
  const contact = await readContact(ctx, reader, personId, on);
  const addresses = await readAddresses(ctx, reader, personId, on);
  const emergencyContacts = await readEmergencyContacts(ctx, reader, personId);
  const immigration = await readImmigration(ctx, reader, personId, on);
  // Staff read the civil identity on the Personal tab of `identity/persons`; only the person reads it here.
  const civil = reader === 'self' ? await readCivil(ctx, reader, personId, on) : null;
  if ([profile, contact, addresses, emergencyContacts, immigration, civil].every(part => part === null)) {
    const reached = await readAbout<{ id: Id }>(ctx, reader, {
      personId,
      tables: [],
      query: ({ where, access }) => ctx.tx.select({ id: peoplePerson.id, ...access }).from(peoplePerson).where(where),
    });
    if (reached.length === 0) return null;
  }
  const serving = await servingOf(ctx, personId, on);
  const requests = await requestsAbout(ctx, reader, { personId, limit: 50 });
  const hidden: Record<string, boolean> = {
    profile: profile === null,
    contact: contact === null,
    address: addresses === null,
    emergency_contact: emergencyContacts === null,
    immigration: immigration === null,
    civil_identity: reader === 'self' ? civil === null : contact === null,
  };
  const groups: FieldGroupView[] = [];
  for (const group of FIELD_GROUPS) {
    const rule = FIELD_GROUP_RULES[group];
    const policy = await policyOf(ctx, group, serving.bounds);
    groups.push({
      group,
      dataClass: rule.dataClass,
      policy: policy.policy,
      evidenceRequired: policy.evidenceRequired,
      revision: await revisionOf(ctx, personId, group),
      hidden: hidden[rule.storage] ?? true,
      pending: requests.find(request => request.group === group && (request.state === 'submitted' || request.state === 'returned' || request.state === 'draft')) ?? null,
    });
  }
  const missing: (readonly [string, string, string])[] = [];
  for (const address of addresses ?? []) {
    for (const [pack, field] of missingPackFields(address.packData, requiredPackFields('address', serving.identities))) missing.push(['address', pack, field]);
  }
  return { personId, on, groups, profile, contact, addresses, emergencyContacts, immigration, civil, missingPackFields: missing, requests };
}

/** A Person's personal data for staff: the groups the reader's rule lets through, the others marked hidden. */
export const personalData = defineQuery('people.personalData', async (ctx, input: { personId: Id }): Promise<PersonalDataView> => {
  await findPerson(ctx, input.personId);
  const view = await viewFor(ctx, 'staff', input.personId);
  if (!view) throw notFound('person');
  return view;
});

export interface MyRelationshipView {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly legalEntityName: string;
  readonly kind: string;
  readonly recordState: string;
  readonly registrationNumber: string | null;
  readonly start: LocalDate;
  readonly end: LocalDate | null;
}

export interface MyPersonalDataView extends PersonalDataView {
  readonly relationships: readonly MyRelationshipView[];
  readonly checkedAt: Instant;
}

/**
 * The signed-in person's own personal data, under the self rule: every group with what they may
 * do about it, their requests, and their relationships. A user linked to no Person is told so.
 */
export const myPersonalData = defineQuery('people.myPersonalData', async (ctx, _input: Record<string, never>): Promise<MyPersonalDataView> => {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) throw refuse('domain_rule_violated', 'not_linked');
  const [person] = await ctx.tx.select({ id: peoplePerson.id }).from(peoplePerson)
    .where(and(eq(peoplePerson.organizationId, ctx.organization.id), eq(peoplePerson.id, personId)));
  if (!person) throw refuse('domain_rule_violated', 'no_record');
  const view = await viewFor(ctx, 'self', personId);
  if (!view) throw refuse('domain_rule_violated', 'no_record');
  const relationships: MyRelationshipView[] = [];
  for (const item of (await relationshipsOf(ctx, { personId })).filter(row => row.recordState !== 'cancelled')) {
    relationships.push({ ...item, legalEntityName: (await getLegalEntity(ctx, { id: item.legalEntityId })).displayName });
  }
  return { ...view, relationships, checkedAt: ctx.clock.now() };
});
