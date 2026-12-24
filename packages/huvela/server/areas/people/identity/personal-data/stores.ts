/**
 * How each field group is stored, read for a change and written: the contact and address Timelines,
 * the emergency contacts as a list of rows, immigration as dated rows, the profile overwritten with
 * audit, and the civil-identity groups through the write of `identity/persons`. Callers name a
 * field group; which table, which Timeline, how values merge and how the revision is computed stay
 * here.
 *
 * The revision of a field group is a short string that changes whenever its stored data does: a
 * change or a request is made against the revision its author read, and a different one is a
 * conflict ("someone changed this meanwhile").
 */
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { recordAuditEvent } from '../../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../../kernel/http';
import { type Id, newId } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { defineTimeline } from '../../../../kernel/timeline';
import { type CivilIdentityValues, civilIdentityTimeline, writeCivilIdentity } from '../persons/civil-identity';
import { personKind } from '../persons/kinds';
import { findPerson, raiseVersion } from '../persons/person-rows';
import type { PersonFieldGroup } from '../persons/ports';
import { type ServingPack, type StoredPackData, upgradePackData } from './domain/pack-data';
import { FIELD_GROUP_RULES, type FieldGroup } from './domain/policy';
import type { ChangeKind } from './domain/requests';
import { refuse } from './errors';
import { addressSlotKind, emergencyContactKind, immigrationKind, profileKind } from './kinds';
import { addressSlotId, peopleAddress, peopleContact, peopleEmergencyContact, peopleImmigration, peopleProfile } from './schema';
import type { GroupValues } from './values';
import { type AddressType, PUBLICATION_FIELDS, type Publication } from './vocabulary';
import { watchImmigration } from './work';

/** Personal e-mail and phones over time. Audit actions `people.contact.changed` and `.corrected`. */
export const contactTimeline = defineTimeline({
  name: 'people.contact',
  table: peopleContact,
  subject: personKind,
  anchors: (_ctx, personId) => ({ personId }),
});

/** One address type of a Person over time (the subject is the Person's slot of that type). Audit actions `people.address.changed` and `.corrected`. */
export const addressTimeline = defineTimeline({
  name: 'people.address',
  table: peopleAddress,
  subject: addressSlotKind,
  anchors: async (ctx, slotId) => {
    const [row] = await ctx.tx.select({ personId: peopleAddress.personId }).from(peopleAddress)
      .where(and(eq(peopleAddress.organizationId, ctx.organization.id), eq(peopleAddress.subjectId, slotId)))
      .limit(1);
    return row ? { personId: row.personId } : {};
  },
});

const NO_PUBLICATION: Publication = Object.fromEntries(PUBLICATION_FIELDS.map(field => [field, false])) as unknown as Publication;

// ---------------------------------------------------------------------------------------------
// Pack fields

/**
 * The stored pack fields after a change: the given packs' data checked against each serving pack's
 * schema for the group and stamped with its version; packs not given keep their data, upgraded
 * when the schema moved on. A pack that does not serve the Person, or declares no schema for the
 * group, is refused.
 */
export function packDataAfter(group: PersonFieldGroup, stored: StoredPackData, given: Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined, packs: readonly ServingPack[]): StoredPackData {
  const out: Record<string, { version: number; data: Record<string, unknown> }> = {};
  for (const [pack, value] of Object.entries(stored)) {
    const schema = packs.find(item => item.pack === pack)?.packData.find(item => item.group === group);
    out[pack] = schema ? upgradePackData(value, schema) : { version: value.version, data: { ...value.data } };
  }
  for (const [pack, data] of Object.entries(given ?? {})) {
    const schema = packs.find(item => item.pack === pack)?.packData.find(item => item.group === group);
    if (!schema) throw refuse('invalid_input', 'pack_data_not_declared', ['values', 'packData', pack]);
    const issues = schema.check(data);
    if (issues.length > 0) throw refuse('invalid_input', 'pack_data_invalid', ['values', 'packData', pack, issues[0]!.field]);
    out[pack] = { version: schema.version, data: { ...data } };
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Current values (no access check: inside a command that authorized, or a read that projects)

export interface ContactValues {
  readonly personalEmail: string | null;
  readonly personalPhone: string | null;
  readonly otherPhone: string | null;
  readonly packData: StoredPackData;
}

export interface AddressValues {
  readonly personId: Id;
  readonly addressType: AddressType;
  readonly line1: string;
  readonly line2: string | null;
  readonly district: string | null;
  readonly city: string;
  readonly region: string | null;
  readonly postalCode: string | null;
  readonly country: string;
  readonly packData: StoredPackData;
}

const EMPTY_CONTACT: ContactValues = { personalEmail: null, personalPhone: null, otherPhone: null, packData: {} };

/** The contact in force on a date, else the latest known, else empty. */
export async function contactOn(ctx: OperationContext, personId: Id, on: LocalDate): Promise<ContactValues> {
  const reading = await contactTimeline.at(ctx, { subjectId: personId, date: on });
  if (reading.state === 'known') return reading.value as ContactValues;
  const history = await contactTimeline.history(ctx, { subjectId: personId });
  const latest = history.rows.at(-1);
  return latest ? latest.value as ContactValues : EMPTY_CONTACT;
}

/** The address of a type in force on a date, else `null`. */
export async function addressOn(ctx: OperationContext, personId: Id, type: AddressType, on: LocalDate): Promise<AddressValues | null> {
  const reading = await addressTimeline.at(ctx, { subjectId: addressSlotId(personId, type), date: on });
  return reading.state === 'known' ? reading.value as AddressValues : null;
}

async function profileRow(ctx: OperationContext, personId: Id) {
  const [row] = await ctx.tx.select().from(peopleProfile)
    .where(and(eq(peopleProfile.organizationId, ctx.organization.id), eq(peopleProfile.personId, personId)))
    .limit(1);
  return row ?? null;
}

async function emergencyRows(ctx: OperationContext, personId: Id) {
  return ctx.tx.select().from(peopleEmergencyContact)
    .where(and(eq(peopleEmergencyContact.organizationId, ctx.organization.id), eq(peopleEmergencyContact.personId, personId)))
    .orderBy(asc(peopleEmergencyContact.position));
}

async function currentImmigration(ctx: OperationContext, personId: Id) {
  return ctx.tx.select().from(peopleImmigration)
    .where(and(eq(peopleImmigration.organizationId, ctx.organization.id), eq(peopleImmigration.personId, personId), isNull(peopleImmigration.replacedAt)))
    .orderBy(desc(peopleImmigration.validFrom));
}

async function latestTimelineRow(ctx: OperationContext, table: typeof peopleContact | typeof peopleAddress, subjects: readonly Id[]): Promise<string> {
  const ids: string[] = [];
  for (const subjectId of subjects) {
    const [row] = await ctx.tx.select({ id: table.id }).from(table)
      .where(and(eq(table.organizationId, ctx.organization.id), eq(table.subjectId, subjectId)))
      .orderBy(desc(table.recordedAt), desc(table.id))
      .limit(1);
    ids.push(row?.id ?? '-');
  }
  return ids.join(',');
}

/** The revision of a field group's stored data. */
export async function revisionOf(ctx: OperationContext, personId: Id, group: FieldGroup): Promise<string> {
  switch (FIELD_GROUP_RULES[group].storage) {
    case 'profile':
      return `profile:${(await profileRow(ctx, personId))?.version ?? 0}`;
    case 'contact':
      return `contact:${await latestTimelineRow(ctx, peopleContact, [personId])}`;
    case 'address':
      return `address:${await latestTimelineRow(ctx, peopleAddress, [addressSlotId(personId, 'residential'), addressSlotId(personId, 'correspondence')])}`;
    case 'emergency_contact':
      return `emergency:${(await emergencyRows(ctx, personId)).map(row => row.id).join(',') || '-'}`;
    case 'immigration':
      return `immigration:${(await currentImmigration(ctx, personId)).map(row => row.id).join(',') || '-'}`;
    case 'civil_identity':
      return `person:${(await findPerson(ctx, personId)).version}`;
  }
}

// ---------------------------------------------------------------------------------------------
// Writing

export interface GroupWrite<G extends FieldGroup = FieldGroup> {
  readonly personId: Id;
  readonly group: G;
  readonly values: GroupValues<G>;
  readonly kind: ChangeKind;
  readonly effectiveDate: LocalDate;
  /** Why (an HR edit's reason, a request's reference): required for a Correction of a Timeline. */
  readonly reason: string;
  readonly evidence: readonly Id[];
  readonly packs: readonly ServingPack[];
}

const pick = <T>(sent: T | undefined, current: T): T => (sent === undefined ? current : sent);

async function writeProfile(ctx: CommandContext, input: Pick<GroupWrite<'profile' | 'preferred_name' | 'pronouns'>, 'personId' | 'values' | 'reason'> & { photoDocumentId?: Id }): Promise<void> {
  const row = await profileRow(ctx, input.personId);
  const values = input.values as Partial<GroupValues<'profile'> & GroupValues<'preferred_name'> & GroupValues<'pronouns'>>;
  const next = {
    preferredName: pick(values.preferredName, row?.preferredName ?? null),
    pronouns: pick(values.pronouns, row?.pronouns ?? null),
    about: pick(values.about, row?.about ?? null),
    languages: pick(values.languages, row?.languages ?? []),
    links: pick(values.links, row?.links ?? []),
    publication: { ...NO_PUBLICATION, ...row?.publication, ...values.publication },
    photoDocumentId: values.removePhoto ? null : input.photoDocumentId ?? row?.photoDocumentId ?? null,
  };
  let id = row?.id;
  if (row) await ctx.tx.update(peopleProfile).set({ ...next, version: row.version + 1 }).where(eq(peopleProfile.id, row.id));
  else {
    id = newId();
    await ctx.tx.insert(peopleProfile).values({ id, organizationId: ctx.organization.id, personId: input.personId, ...next });
  }
  const columns = { preferredName: peopleProfile.preferredName, pronouns: peopleProfile.pronouns, about: peopleProfile.about, languages: peopleProfile.languages, links: peopleProfile.links, publication: peopleProfile.publication, photoDocumentId: peopleProfile.photoDocumentId };
  await recordAuditEvent(ctx, {
    action: 'people.profile.changed',
    subject: { kind: profileKind, id: id!, personId: input.personId },
    reason: input.reason,
    changes: [{ table: peopleProfile, id: id!, fields: Object.entries(columns).filter(([key]) => JSON.stringify(next[key as keyof typeof next]) !== JSON.stringify(row?.[key as keyof typeof next] ?? null)).map(([, column]) => column) }],
  });
}

/** The caller stored a photo attached to this Person; document ids are never accepted from profile forms. */
export async function setProfilePhoto(ctx: CommandContext, personId: Id, photoDocumentId: Id): Promise<void> {
  await writeProfile(ctx, { personId, photoDocumentId, values: { publication: { photo: true } }, reason: 'Publish profile photo' });
}

async function writeContact(ctx: CommandContext, input: GroupWrite<'personal_phone' | 'personal_email'>): Promise<void> {
  const current = await contactOn(ctx, input.personId, input.effectiveDate);
  const values = input.values as Partial<GroupValues<'personal_phone'> & GroupValues<'personal_email'>>;
  const value: ContactValues = {
    personalEmail: pick(values.personalEmail, current.personalEmail),
    personalPhone: pick(values.personalPhone, current.personalPhone),
    otherPhone: pick(values.otherPhone, current.otherPhone),
    packData: packDataAfter('contact', current.packData, undefined, input.packs),
  };
  const write = { subjectId: input.personId, from: input.effectiveDate, value, reason: input.reason };
  if (input.kind === 'correction') await contactTimeline.correct(ctx, write);
  else await contactTimeline.change(ctx, write);
}

async function writeAddress(ctx: CommandContext, input: GroupWrite<'address'>): Promise<void> {
  const values = input.values;
  const current = await addressOn(ctx, input.personId, values.type, input.effectiveDate);
  const value: AddressValues = {
    personId: input.personId,
    addressType: values.type,
    line1: values.line1,
    line2: values.line2 ?? null,
    district: values.district ?? null,
    city: values.city,
    region: values.region ?? null,
    postalCode: values.postalCode ?? null,
    country: values.country,
    packData: packDataAfter('address', current?.packData ?? {}, values.packData, input.packs),
  };
  const write = { subjectId: addressSlotId(input.personId, values.type), from: input.effectiveDate, value, reason: input.reason };
  if (input.kind === 'correction') await addressTimeline.correct(ctx, write);
  else await addressTimeline.change(ctx, write);
}

async function writeEmergencyContacts(ctx: CommandContext, input: GroupWrite<'emergency_contacts'>): Promise<void> {
  const before = await emergencyRows(ctx, input.personId);
  await ctx.tx.delete(peopleEmergencyContact)
    .where(and(eq(peopleEmergencyContact.organizationId, ctx.organization.id), eq(peopleEmergencyContact.personId, input.personId)));
  const rows = input.values.contacts.map((contact, index) => ({
    id: newId(),
    organizationId: ctx.organization.id,
    personId: input.personId,
    position: index + 1,
    name: contact.name,
    relation: contact.relation,
    phone: contact.phone,
    otherPhone: contact.otherPhone ?? null,
  }));
  if (rows.length > 0) await ctx.tx.insert(peopleEmergencyContact).values(rows);
  const fields = [peopleEmergencyContact.name, peopleEmergencyContact.relation, peopleEmergencyContact.phone, peopleEmergencyContact.otherPhone];
  await recordAuditEvent(ctx, {
    action: 'people.emergency_contacts.replaced',
    subject: { kind: emergencyContactKind, id: input.personId, personId: input.personId },
    reason: input.reason,
    changes: [
      ...before.map(row => ({ table: peopleEmergencyContact, id: row.id, fields })),
      ...rows.map(row => ({ table: peopleEmergencyContact, id: row.id, fields })),
    ],
  });
}

async function writeImmigration(ctx: CommandContext, input: GroupWrite<'immigration'>): Promise<void> {
  const values = input.values;
  if (values.validTo && LocalDate.compare(values.validTo, values.validFrom) < 0) throw refuse('invalid_input', 'valid_to_before_from', ['values', 'validTo']);
  const previous = (await currentImmigration(ctx, input.personId)).filter(row => row.country === values.country);
  for (const row of previous) await ctx.tx.update(peopleImmigration).set({ replacedAt: ctx.clock.now() }).where(eq(peopleImmigration.id, row.id));
  const id = newId();
  await ctx.tx.insert(peopleImmigration).values({
    id,
    organizationId: ctx.organization.id,
    personId: input.personId,
    status: values.status,
    permitNumber: values.permitNumber ?? null,
    country: values.country,
    validFrom: values.validFrom,
    validTo: values.validTo ?? null,
    documentId: input.evidence[0] ?? null,
  });
  await recordAuditEvent(ctx, {
    action: input.kind === 'correction' ? 'people.immigration.corrected' : 'people.immigration.recorded',
    subject: { kind: immigrationKind, id, personId: input.personId },
    reason: input.reason,
    changes: [
      { table: peopleImmigration, id, fields: [peopleImmigration.status, peopleImmigration.permitNumber, peopleImmigration.country, peopleImmigration.validFrom, peopleImmigration.validTo, peopleImmigration.documentId] },
      ...previous.map(row => ({ table: peopleImmigration, id: row.id, fields: [peopleImmigration.replacedAt] })),
    ],
  });
  await watchImmigration(ctx, { personId: input.personId, immigrationId: id, validTo: values.validTo ?? null });
}

/** The civil identity's values as a write takes them, from a stored row. */
function civilValuesOf(stored: Record<string, unknown>): CivilIdentityValues {
  const packData = (stored.packData ?? {}) as StoredPackData;
  return {
    legalName: stored.legalName as string,
    givenNames: (stored.givenNames ?? null) as string | null,
    familyNames: (stored.familyNames ?? null) as string | null,
    socialName: (stored.socialName ?? null) as string | null,
    socialGivenNames: (stored.socialGivenNames ?? null) as string | null,
    socialFamilyNames: (stored.socialFamilyNames ?? null) as string | null,
    sex: (stored.sex ?? null) as CivilIdentityValues['sex'],
    maritalStatus: (stored.maritalStatus ?? null) as string | null,
    nationalities: (stored.nationalities ?? []) as string[],
    educationLevel: (stored.educationLevel ?? null) as string | null,
    birthDate: (stored.birthDate ?? null) as LocalDate | null,
    birthPlace: (stored.birthPlace ?? null) as string | null,
    birthCountry: (stored.birthCountry ?? null) as string | null,
    parentNames: (stored.parentNames ?? []) as string[],
    packData: Object.fromEntries(Object.entries(packData).map(([pack, value]) => [pack, value.data])),
  };
}

async function writeCivil(ctx: CommandContext, input: GroupWrite): Promise<void> {
  const reading = await civilIdentityTimeline.at(ctx, { subjectId: input.personId, date: input.effectiveDate });
  let stored: Record<string, unknown> | null = reading.state === 'known' ? reading.value as Record<string, unknown> : null;
  if (!stored) stored = ((await civilIdentityTimeline.history(ctx, { subjectId: input.personId })).rows.at(-1)?.value ?? null) as Record<string, unknown> | null;
  if (!stored) throw refuse('domain_rule_violated', 'civil_identity_unknown');
  const values = { ...civilValuesOf(stored), ...Object.fromEntries(Object.entries(input.values).filter(([, value]) => value !== undefined)) } as CivilIdentityValues;
  const row = await findPerson(ctx, input.personId, { lock: true });
  await writeCivilIdentity(ctx, { personId: input.personId, kind: input.kind, from: input.effectiveDate, values, reason: input.reason });
  await raiseVersion(ctx, row);
}

/** Writes a field group's change; the caller authorized it and records the change request row. */
export async function writeGroup(ctx: CommandContext, input: GroupWrite): Promise<void> {
  switch (FIELD_GROUP_RULES[input.group].storage) {
    case 'profile':
      return writeProfile(ctx, input as GroupWrite<'profile'>);
    case 'contact':
      return writeContact(ctx, input as GroupWrite<'personal_phone'>);
    case 'address':
      return writeAddress(ctx, input as GroupWrite<'address'>);
    case 'emergency_contact':
      return writeEmergencyContacts(ctx, input as GroupWrite<'emergency_contacts'>);
    case 'immigration':
      return writeImmigration(ctx, input as GroupWrite<'immigration'>);
    case 'civil_identity':
      return writeCivil(ctx, input);
  }
}
