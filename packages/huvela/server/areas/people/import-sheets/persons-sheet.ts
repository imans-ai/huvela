/**
 * The Persons sheet (`people.persons`; ADR 0018): civil identity, Identifiers, contact and address,
 * one row per Person, matched by the primary Identifier.
 *
 * - The Identifier is validated by the pack of its issuing country (`checkValue` of
 *   `identity/persons`): an invalid value refuses the row with the pack's copy key, before anything
 *   is written.
 * - A new Person is created through `insertPerson` with the Import Run as origin of the civil
 *   identity's first row, valid from the row's `since` date or the run's cutover date: before it the
 *   civil identity reads `unknown`.
 * - A known Person whose values differ gets a Change from the same date (before go-live). Birth data
 *   and parents' names change only by Correction, which an import never makes: such a row is refused.
 * - Contact (personal e-mail and phone) and the residential address are written through the
 *   personal-data group's own store, from the same date, as an HR change that needs no request: the
 *   import is the administrator's act.
 * - Never: a password, a Host User, a protected record or a Voluntary Self-identification.
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type CellValue, type FieldChange, type RecordRef, type RowIssue, type RowPlan, type SheetColumn, type SheetDefinition, commandStep, planRows } from '../../../kernel/import';
import type { LocalDate } from '../../../kernel/time';
import type { Origin } from '../../../kernel/timeline';
import { servingOf } from '../identity/personal-data/serving';
import { addressOn, contactOn, writeGroup } from '../identity/personal-data/stores';
import { parseValues } from '../identity/personal-data/values';
import { type CivilIdentityValues, civilIdentityTimeline, storedValues, writeCivilIdentity } from '../identity/persons/civil-identity';
import { type Checked, type IdentifierInput, checkValue, insertIdentifier } from '../identity/persons/identifiers';
import { personKind } from '../identity/persons/kinds';
import { findPerson, raiseVersion } from '../identity/persons/person-rows';
import { insertPerson } from '../identity/persons/persons';
import { peoplePersonIdentifier } from '../identity/persons/schema';
import { peopleRelationship } from '../relationships/core/schema';
import { KEY, SHEETS, column, compact, dateOf, issueOf, listOf, refused, required, text } from './cells';

const SHEET = 'persons';
const PI = { dataClass: 'personal_identity' as const };

export const PERSON_COLUMNS: readonly SheetColumn[] = [
  column(SHEET, 'identifier_scheme', 'text', { required: true, maxLength: 40 }),
  column(SHEET, 'identifier_value', 'text', { required: true, maxLength: 64, ...PI }),
  column(SHEET, 'identifier_country', 'text', { maxLength: 2, ...PI }),
  column(SHEET, 'legal_name', 'text', { required: true, maxLength: 200, ...PI }),
  column(SHEET, 'given_names', 'text', { maxLength: 200, ...PI }),
  column(SHEET, 'family_names', 'text', { maxLength: 200, ...PI }),
  column(SHEET, 'social_name', 'text', { maxLength: 200, ...PI }),
  column(SHEET, 'social_given_names', 'text', { maxLength: 200, ...PI }),
  column(SHEET, 'social_family_names', 'text', { maxLength: 200, ...PI }),
  column(SHEET, 'sex', 'option', { options: ['female', 'male', 'unspecified'], ...PI }),
  column(SHEET, 'birth_date', 'date', PI),
  column(SHEET, 'birth_place', 'text', { maxLength: 200, ...PI }),
  column(SHEET, 'birth_country', 'text', { maxLength: 2, ...PI }),
  column(SHEET, 'nationalities', 'text', { maxLength: 40, ...PI }),
  column(SHEET, 'marital_status', 'text', { maxLength: 40, ...PI }),
  column(SHEET, 'education_level', 'text', { maxLength: 40, ...PI }),
  column(SHEET, 'parent_names', 'text', { maxLength: 400, ...PI }),
  column(SHEET, 'second_identifier_scheme', 'text', { maxLength: 40 }),
  column(SHEET, 'second_identifier_value', 'text', { maxLength: 64, ...PI }),
  column(SHEET, 'second_identifier_country', 'text', { maxLength: 2, ...PI }),
  column(SHEET, 'personal_email', 'text', { maxLength: 254, ...PI }),
  column(SHEET, 'personal_phone', 'text', { maxLength: 40, ...PI }),
  column(SHEET, 'address_line1', 'text', { maxLength: 200, ...PI }),
  column(SHEET, 'address_line2', 'text', { maxLength: 200, ...PI }),
  column(SHEET, 'district', 'text', { maxLength: 120, ...PI }),
  column(SHEET, 'city', 'text', { maxLength: 120, ...PI }),
  column(SHEET, 'region', 'text', { maxLength: 120, ...PI }),
  column(SHEET, 'postal_code', 'text', { maxLength: 20, ...PI }),
  column(SHEET, 'address_country', 'text', { maxLength: 2, ...PI }),
  column(SHEET, 'since', 'date'),
];

/** The civil-identity fields by column, as the file and the stored row name them. */
const CIVIL_FIELDS = [
  ['legal_name', 'legalName'],
  ['given_names', 'givenNames'],
  ['family_names', 'familyNames'],
  ['social_name', 'socialName'],
  ['social_given_names', 'socialGivenNames'],
  ['social_family_names', 'socialFamilyNames'],
  ['sex', 'sex'],
  ['birth_date', 'birthDate'],
  ['birth_place', 'birthPlace'],
  ['birth_country', 'birthCountry'],
  ['nationalities', 'nationalities'],
  ['marital_status', 'maritalStatus'],
  ['education_level', 'educationLevel'],
  ['parent_names', 'parentNames'],
] as const;

/** Fields a Change never alters (they change only by Correction). */
const CORRECTION_ONLY = ['birthDate', 'birthPlace', 'birthCountry', 'parentNames'];

/** The personal-data field groups the sheet writes, each with its columns by field. */
const PERSONAL_GROUPS = ['personal_email', 'personal_phone', 'address'] as const;
type PersonalGroup = (typeof PERSONAL_GROUPS)[number];
type PersonalValues = Readonly<Record<string, string | null>>;

const PERSONAL_FIELDS: Readonly<Record<PersonalGroup, readonly (readonly [string, string])[]>> = {
  personal_email: [['personal_email', 'personalEmail']],
  personal_phone: [['personal_phone', 'personalPhone']],
  address: [
    ['address_line1', 'line1'], ['address_line2', 'line2'], ['district', 'district'], ['city', 'city'], ['region', 'region'], ['postal_code', 'postalCode'],
    ['address_country', 'country'],
  ],
};

/** The residential address is the one an import file carries. */
const ADDRESS_TYPE = 'residential';

type CivilField = (typeof CIVIL_FIELDS)[number][1];
type CivilValue = string | readonly string[] | null;

/** The civil-identity values a row gives (empty cells left out), as `CivilIdentityValues` names them. */
function civilOf(values: Readonly<Record<string, CellValue>>): Partial<Record<CivilField, CivilValue>> {
  const out: Partial<Record<CivilField, CivilValue>> = {};
  for (const [code, field] of CIVIL_FIELDS) {
    if (text(values[code]) === null) continue;
    if (field === 'nationalities') out[field] = listOf(values[code]).map(item => item.toUpperCase());
    else if (field === 'parentNames') out[field] = listOf(values[code]);
    else if (field === 'birthCountry') out[field] = required(values[code]).toUpperCase();
    else out[field] = required(values[code]);
  }
  return out;
}

const sameValue = (a: CivilValue | undefined, b: CivilValue | undefined): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const asCell = (value: CivilValue | undefined): CellValue => (value === undefined || value === null ? null : typeof value === 'string' ? value : value.join('; '));

/** The personal-data values a row gives for a group, or `null` when it gives none. */
function personalOf(values: Readonly<Record<string, CellValue>>, group: PersonalGroup): PersonalValues | null {
  const normalised = (field: string, value: string | null) => (value === null ? null : field === 'country' ? value.toUpperCase() : field === 'personalEmail' ? value.toLowerCase() : value);
  const pairs = PERSONAL_FIELDS[group].map(([code, field]) => [field, normalised(field, text(values[code]))] as const);
  return pairs.some(([, value]) => value !== null) ? Object.fromEntries(pairs) : null;
}

/** What a group holds on a date, as the sheet compares it (`null`: nothing). */
async function personalOn(ctx: OperationContext, personId: Id, group: PersonalGroup, on: LocalDate): Promise<PersonalValues | null> {
  if (group === 'address') {
    const address = await addressOn(ctx, personId, ADDRESS_TYPE, on);
    return address
      ? { line1: address.line1, line2: address.line2, district: address.district, city: address.city, region: address.region, postalCode: address.postalCode, country: address.country }
      : null;
  }
  const contact = await contactOn(ctx, personId, on);
  return group === 'personal_email' ? { personalEmail: contact.personalEmail } : { personalPhone: contact.personalPhone };
}

/** The group's values in the shape the personal-data group takes them. */
function groupInput(write: PersonalWrite): unknown {
  if (write.group !== 'address') return write.values;
  return { type: ADDRESS_TYPE, ...Object.fromEntries(Object.entries(write.values).filter(([, value]) => value !== null)) };
}

/** The identifiers a row gives: the primary, and the second when both its cells are filled. */
function identifiersOf(values: Readonly<Record<string, CellValue>>): IdentifierInput[] {
  const out: IdentifierInput[] = [{ scheme: required(values.identifier_scheme), issuingCountry: text(values.identifier_country)?.toUpperCase() ?? null, value: required(values.identifier_value), source: 'import' }];
  const scheme = text(values.second_identifier_scheme);
  const value = text(values.second_identifier_value);
  if (scheme !== null && value !== null) out.push({ scheme, issuingCountry: text(values.second_identifier_country)?.toUpperCase() ?? null, value, source: 'import' });
  return out;
}

/** The Persons holding a checked identifier (normally one). */
export async function holdersOf(ctx: OperationContext, checked: Pick<Checked, 'scheme' | 'issuingCountry' | 'value'>): Promise<Id[]> {
  const rows = await ctx.tx.select({ personId: peoplePersonIdentifier.personId }).from(peoplePersonIdentifier)
    .where(and(
      eq(peoplePersonIdentifier.organizationId, ctx.organization.id),
      eq(peoplePersonIdentifier.scheme, checked.scheme),
      eq(peoplePersonIdentifier.issuingCountry, checked.issuingCountry),
      eq(peoplePersonIdentifier.value, checked.value),
      isNull(peoplePersonIdentifier.correctedAt),
    ));
  return [...new Set(rows.map(row => row.personId))];
}

/**
 * The Person a primary Identifier names: checked by the pack, then looked up among stored Persons.
 * Throws the pack's typed refusal for an invalid value.
 */
export async function personByIdentifier(ctx: OperationContext, key: Pick<IdentifierInput, 'scheme' | 'issuingCountry' | 'value'>): Promise<{ checked: Checked; personId: Id | null }> {
  const checked = await checkValue(ctx, key);
  const [personId] = await holdersOf(ctx, checked);
  return { checked, personId: personId ?? null };
}

interface PersonalWrite {
  readonly group: PersonalGroup;
  readonly values: PersonalValues;
}

/**
 * Writes contact and address from a date through the personal-data group's store, checked against
 * its value shapes; a refusal names the group's field. The personal-data Timelines keep no origin.
 */
async function writePersonal(ctx: CommandContext, personId: Id, writes: readonly PersonalWrite[], from: LocalDate): Promise<void> {
  if (writes.length === 0) return;
  const serving = await servingOf(ctx, personId, from);
  for (const write of writes) {
    await writeGroup(ctx, {
      personId,
      group: write.group,
      values: parseValues(write.group, groupInput(write)),
      kind: 'change',
      effectiveDate: from,
      reason: 'import',
      evidence: [],
      packs: serving.identities,
    });
  }
}

interface ImportPersonInput {
  readonly civilIdentity: CivilIdentityValues & { readonly from: LocalDate };
  readonly identifiers: readonly IdentifierInput[];
  readonly personal: readonly PersonalWrite[];
  readonly origin: Origin;
}

/** Creates an imported Person: the record, the civil identity from the row's date with the run as origin, the identifiers, contact and address. */
export const importPerson = defineCommand('people.importPerson', async (ctx, input: ImportPersonInput) => {
  const created = await insertPerson(ctx, { civilIdentity: input.civilIdentity, identifiers: input.identifiers, origin: input.origin });
  await writePersonal(ctx, created.id, input.personal, input.civilIdentity.from);
  return created;
});

interface UpdatePersonInput {
  readonly personId: Id;
  /** The civil identity to hold from `from`, or `null` when it does not change. */
  readonly civilIdentity: CivilIdentityValues | null;
  readonly from: LocalDate;
  readonly addIdentifiers: readonly IdentifierInput[];
  readonly personal: readonly PersonalWrite[];
  readonly origin: Origin;
}

/** Updates a known Person from the row's date (before go-live): the civil identity as a Change, missing identifiers, contact and address. Send the Person's version. */
export const updateImportedPerson = defineCommand('people.updateImportedPerson', async (ctx, input: UpdatePersonInput) => {
  const row = await findPerson(ctx, input.personId, { lock: true });
  ctx.expectVersion(row.version);
  if (input.civilIdentity) await writeCivilIdentity(ctx, { personId: row.id, kind: 'change', from: input.from, values: input.civilIdentity, origin: input.origin });
  for (const identifier of input.addIdentifiers) await insertIdentifier(ctx, row.id, identifier);
  await writePersonal(ctx, row.id, input.personal, input.from);
  return { id: row.id, version: await raiseVersion(ctx, row) };
});

/**
 * Undoes an imported Person for a revert: refused once the Person has a relationship that is not
 * cancelled (the relationships sheet's undo runs first). The Person stays, with no relationship
 * and its civil identity marked as imported: Timeline rows are removed only by an approved
 * disposal (ADR 0011). Send the version the commit left.
 */
export const revertImportedPerson = defineCommand('people.revertImportedPerson', async (ctx, input: { id: Id }) => {
  const row = await findPerson(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  const [active] = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.personId, row.id), inArray(peopleRelationship.recordState, ['draft', 'confirmed'])))
    .limit(1);
  if (active) throw new HuvelaError('domain_rule_violated', { i18nKey: `${KEY}.issues.person_has_relationships`, message: 'people import: the Person has relationships' });
  await recordAuditEvent(ctx, { action: 'people.person.import_reverted', subject: { kind: personKind, id: row.id, personId: row.id }, reason: 'import_reverted' });
  return { id: row.id, version: await raiseVersion(ctx, row) };
});

/** What the plan of one row found: the issues, or the plan. */
async function planPerson(ctx: OperationContext, values: Readonly<Record<string, CellValue>>, cutoverDate: LocalDate, origin: Origin): Promise<RowPlan> {
  const [primary, ...others] = identifiersOf(values);
  const { checked, personId } = await personByIdentifier(ctx, primary!);
  const from = dateOf(values.since) ?? cutoverDate;
  const civil = civilOf(values);
  const personal = PERSONAL_GROUPS
    .map(group => ({ group, values: personalOf(values, group) }))
    .filter((item): item is PersonalWrite => item.values !== null);
  // The personal-data group's shapes refuse a bad e-mail, phone or address: the row's issue, by `planRows`.
  for (const write of personal) parseValues(write.group, groupInput(write));
  const extra: IdentifierInput[] = [];
  for (const identifier of others) {
    const second = await checkValue(ctx, identifier);
    const holders = await holdersOf(ctx, second);
    if (holders.some(holder => holder !== personId)) return refused('second_identifier_value', 'identifier_held_by_another');
    if (personId === null || !holders.includes(personId)) extra.push(identifier);
  }

  if (personId === null) {
    const created: CivilIdentityValues = { ...(civil as unknown as Partial<CivilIdentityValues>), legalName: required(values.legal_name) };
    await storedValues(ctx, created, from);
    return {
      action: 'create',
      subject: {},
      step: commandStep(importPerson, {
        civilIdentity: { ...created, from },
        identifiers: [{ ...primary!, issuingCountry: checked.issuingCountry }, ...extra],
        personal,
        origin,
      }, { created: result => ({ kind: 'person', id: result.id, version: result.version }) }),
    };
  }

  const person = await findPerson(ctx, personId);
  const ref: RecordRef = { kind: 'person', id: personId, version: person.version };
  const reading = await civilIdentityTimeline.at(ctx, { subjectId: personId, date: from });
  const current = reading.state === 'known' ? reading.value as unknown as Record<CivilField, CivilValue> : null;
  const changes: FieldChange[] = [];
  for (const [code, field] of CIVIL_FIELDS) {
    const next = civil[field];
    if (next === undefined) continue;
    const before = current?.[field] ?? null;
    if (!sameValue(before, next)) changes.push({ column: code, from: asCell(before), to: asCell(next) });
  }
  if (current !== null && changes.some(change => CORRECTION_ONLY.includes(CIVIL_FIELDS.find(([code]) => code === change.column)![1]))) {
    return refused('birth_date', 'correction_only');
  }
  const personalChanges: PersonalWrite[] = [];
  for (const write of personal) {
    const held = await personalOn(ctx, personId, write.group, from);
    const differing = Object.entries(write.values).filter(([field, value]) => value !== null && (held?.[field] ?? null) !== value);
    if (differing.length === 0) continue;
    personalChanges.push({ group: write.group, values: { ...held, ...Object.fromEntries(Object.entries(write.values).filter(([, value]) => value !== null)) } });
    for (const [field, value] of differing) {
      const code = PERSONAL_FIELDS[write.group].find(([, name]) => name === field)?.[0] ?? field;
      changes.push({ column: code, from: held?.[field] ?? null, to: value });
    }
  }
  for (const identifier of extra) changes.push({ column: 'second_identifier_value', from: null, to: compact(identifier.value) });
  if (changes.length === 0) return { action: 'unchanged', ref, subject: { personId } };
  const civilChanged = changes.some(change => CIVIL_FIELDS.some(([code]) => code === change.column));
  const kept = Object.fromEntries(CIVIL_FIELDS.map(([, field]) => [field, current?.[field] ?? null]));
  const merged: CivilIdentityValues | null = civilChanged
    ? { ...(kept as unknown as Partial<CivilIdentityValues>), ...(civil as unknown as Partial<CivilIdentityValues>), legalName: required(values.legal_name) }
    : null;
  if (merged) await storedValues(ctx, merged, from);
  return {
    action: 'update',
    ref,
    changes,
    subject: { personId },
    step: commandStep(updateImportedPerson, { personId, civilIdentity: merged, from, addIdentifiers: extra, personal: personalChanges, origin }, { options: { expectedVersion: person.version } }),
  };
}

export const personsSheet: SheetDefinition = {
  code: SHEETS.persons,
  module: 'people',
  labelKey: `${KEY}.${SHEET}.label`,
  columns: PERSON_COLUMNS,
  matchKeys: ['identifier_scheme', 'identifier_value'],
  async validate(_ctx, rows) {
    return rows.flatMap((row) => {
      const found: { row: typeof row; issue: RowIssue }[] = [];
      const email = text(row.values.personal_email);
      if (email !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) found.push({ row, issue: issueOf('personal_email', 'email_format') });
      for (const code of ['identifier_country', 'second_identifier_country', 'birth_country', 'address_country']) {
        const value = text(row.values[code]);
        if (value !== null && !/^[A-Za-z]{2}$/.test(value)) found.push({ row, issue: issueOf(code, 'country_code') });
      }
      if (listOf(row.values.nationalities).some(item => !/^[A-Za-z]{2}$/.test(item))) found.push({ row, issue: issueOf('nationalities', 'country_code') });
      return found;
    });
  },
  async plan(ctx, rows, context) {
    return planRows(rows, row => planPerson(ctx, row.values, context.cutoverDate, context.origin));
  },
  undo(record) {
    return commandStep(revertImportedPerson, { id: record.id });
  },
};
