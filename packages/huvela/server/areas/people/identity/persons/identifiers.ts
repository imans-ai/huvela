/**
 * Identifiers of a Person (ADR 0014 item 2): add, verify, end and correct, the list of a Person's
 * identifiers, and the exact lookup of a Person by one.
 *
 * - Values are normalised and validated by the scheme of the pack of the issuing country (the
 *   `generic` implementation where that pack has none).
 * - A unique scheme is unique per Organization on the normalised value, verified or not. A
 *   collision is a conflict to review: nothing is written, and the other Person's id and everyday
 *   name are named only to a viewer who also reaches that Person.
 * - Values never reach an audit event, an outbox event or a notification: events name the field.
 * - The lookup is exact (scheme, issuing country, normalised value): there is no partial match. It
 *   needs `personal_identity`, and every lookup that finds someone writes an access-log entry.
 */
import { and, asc, eq, isNull, ne } from 'drizzle-orm';
import { recordAuditEvent } from '../../../../kernel/audit';
import { HuvelaError } from '../../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import { type Id, newId } from '../../../../kernel/ids';
import { type Instant, LocalDate } from '../../../../kernel/time';
import { type IdentifierValidity, placeIdentifier, validInterval, validityOn } from './domain/identifiers';
import { notFound, refuse } from './errors';
import { defaultCountry, identityFor, schemesFor } from './identity';
import { personIdentifierKind, personToday } from './kinds';
import { everydayNames } from './names';
import { findPerson } from './person-rows';
import { authorizeAboutPerson, reachesPerson, readAboutPersons } from './reach';
import { IDENTIFIER_SOURCES, type IdentifierSource, peoplePerson, peoplePersonIdentifier } from './schema';

const COUNTRY = /^[A-Z]{2}$/;
const MAX_VALUE = 64;

export interface IdentifierInput {
  /** The pack's scheme code (`cpf`, `tax_id`). */
  readonly scheme: string;
  /** ISO 3166-1 alpha-2; default: the Organization's default country. */
  readonly issuingCountry?: string | null;
  readonly value: string;
  readonly validFrom?: LocalDate | null;
  readonly validTo?: LocalDate | null;
  /** Default `hr`. */
  readonly source?: IdentifierSource;
  /** Recorded as verified now (the specialist saw the document). */
  readonly verified?: boolean;
}

/** One identifier as read. `value` and `formatted` are absent for a reader without `personal_identity`. */
export interface IdentifierView {
  readonly id: Id;
  readonly personId: Id;
  readonly scheme: string;
  /** Copy key of the scheme's name, from the pack of the issuing country. */
  readonly schemeLabelKey: string;
  readonly issuingCountry: string;
  readonly pack: string;
  readonly value?: string;
  readonly formatted?: string;
  readonly unique: boolean;
  readonly validFrom: LocalDate | null;
  readonly validTo: LocalDate | null;
  readonly validity: IdentifierValidity;
  readonly verifiedAt: Instant | null;
  readonly source: IdentifierSource;
  readonly correctedAt: Instant | null;
  readonly replacedById: Id | null;
  readonly version: number;
}

const country = (value: string | null | undefined) => (value ? value.trim().toUpperCase() : null);

export interface Checked {
  readonly scheme: string;
  readonly issuingCountry: string;
  readonly pack: string;
  readonly value: string;
  readonly unique: boolean;
}

/**
 * Normalises and validates a value through the scheme of the issuing country's pack. Exported
 * inside the area for the import's plan, which checks a row before anything is written.
 */
export async function checkValue(ctx: OperationContext, input: { scheme: string; issuingCountry?: string | null; value: string }): Promise<Checked> {
  const issuingCountry = country(input.issuingCountry) ?? await defaultCountry(ctx);
  if (issuingCountry === null || !COUNTRY.test(issuingCountry)) throw refuse('invalid_input', 'issuing_country', ['issuingCountry']);
  const on = personToday(ctx);
  const { schemes, serving } = await schemesFor(ctx, issuingCountry, on);
  const scheme = schemes.find(item => item.code === input.scheme);
  if (!scheme) throw refuse('invalid_input', 'unknown_scheme', ['scheme']);
  const raw = (input.value ?? '').trim();
  if (raw.length === 0 || raw.length > MAX_VALUE) throw refuse('invalid_input', 'identifier_format', ['value']);
  const checked = serving.port.validateIdentifier(scheme.code, raw, on);
  if (!checked.valid) throw refuse('invalid_input', checked.reason === 'check_digits' ? 'identifier_check_digits' : 'identifier_format', ['value']);
  return { scheme: scheme.code, issuingCountry, pack: serving.pack, value: checked.value, unique: scheme.unique };
}

/** The conflict of a unique value held by another Person: named only to a viewer who reaches that Person too. */
async function conflict(ctx: OperationContext, otherPersonId: Id): Promise<HuvelaError> {
  const entitled = await reachesPerson(ctx, 'huvela.people.view', otherPersonId);
  const name = entitled ? (await everydayNames(ctx, [otherPersonId])).get(otherPersonId) ?? null : null;
  return conflictError(entitled && name !== null ? { personId: otherPersonId, name } : null);
}

const unnamedConflict = () => conflictError(null);

function conflictError(other: { personId: Id; name: string } | null): HuvelaError {
  return new HuvelaError('domain_rule_violated', {
    i18nKey: `huvela.people.identity_persons.errors.${other ? 'identifier_conflict_named' : 'identifier_conflict'}`,
    params: other ? { personId: other.personId, name: other.name } : {},
    message: 'people: a unique identifier is held by another Person',
    details: {
      rule: 'identifier_conflict',
      conflict: other ? { personId: other.personId, displayName: other.name } : null,
      issues: [{ path: ['value'], code: 'identifier_conflict', message: 'huvela.people.identity_persons.errors.identifier_conflict' }],
    },
  });
}

async function heldRows(ctx: OperationContext, checked: Checked, except: Id | null) {
  return ctx.tx.select({ identifierId: peoplePersonIdentifier.id, personId: peoplePersonIdentifier.personId }).from(peoplePersonIdentifier)
    .where(and(
      eq(peoplePersonIdentifier.organizationId, ctx.organization.id),
      eq(peoplePersonIdentifier.scheme, checked.scheme),
      eq(peoplePersonIdentifier.issuingCountry, checked.issuingCountry),
      eq(peoplePersonIdentifier.value, checked.value),
      isNull(peoplePersonIdentifier.correctedAt),
      except ? ne(peoplePersonIdentifier.id, except) : undefined,
    ));
}

const isUniqueViolation = (error: unknown) => {
  const found = error as { code?: string; cause?: { code?: string } };
  return found?.code === '23505' || found?.cause?.code === '23505';
};

/** Checks a value can be placed on a Person: a conflict or a repeat is refused before anything is written. */
async function place(ctx: OperationContext, personId: Id, checked: Checked, except: Id | null): Promise<void> {
  const placement = placeIdentifier({ personId, unique: checked.unique, held: await heldRows(ctx, checked, except) });
  if (placement.kind === 'conflict') throw await conflict(ctx, placement.personId as Id);
  if (placement.kind === 'already_held') throw refuse('domain_rule_violated', 'identifier_already_held', ['value']);
}

function dates(input: { validFrom?: LocalDate | null; validTo?: LocalDate | null }) {
  const validFrom = input.validFrom ? LocalDate.parse(input.validFrom) : null;
  const validTo = input.validTo ? LocalDate.parse(input.validTo) : null;
  if (!validInterval(validFrom, validTo)) throw refuse('invalid_input', 'validity_order', ['validTo']);
  return { validFrom, validTo };
}

/**
 * Inserts an identifier on a Person whose write the caller authorized (creating a Person, the
 * import's plan). Records its audit event, naming the value without holding it.
 */
export async function insertIdentifier(ctx: CommandContext, personId: Id, input: IdentifierInput): Promise<Id> {
  const checked = await checkValue(ctx, input);
  const { validFrom, validTo } = dates(input);
  const source = input.source ?? 'hr';
  if (!(IDENTIFIER_SOURCES as readonly string[]).includes(source)) throw refuse('invalid_input', 'unknown_code', ['source']);
  await place(ctx, personId, checked, null);
  const id = newId();
  try {
    await ctx.tx.insert(peoplePersonIdentifier).values({
      id,
      organizationId: ctx.organization.id,
      personId,
      scheme: checked.scheme,
      issuingCountry: checked.issuingCountry,
      pack: checked.pack,
      value: checked.value,
      uniqueInOrganization: checked.unique,
      validFrom,
      validTo,
      verifiedAt: input.verified ? ctx.clock.now() : null,
      source,
    });
  }
  catch (error) {
    // Another writer placed the same value between the check and the insert; the transaction is
    // aborted, so the other Person cannot be looked up to be named.
    if (isUniqueViolation(error)) throw unnamedConflict();
    throw error;
  }
  await recordAuditEvent(ctx, {
    action: 'people.identifier.added',
    subject: { kind: personIdentifierKind, id, personId },
    changes: [{
      table: peoplePersonIdentifier,
      id,
      fields: [{ column: peoplePersonIdentifier.scheme, to: checked.scheme }, { column: peoplePersonIdentifier.issuingCountry, to: checked.issuingCountry }, peoplePersonIdentifier.value],
    }],
  });
  return id;
}

async function findIdentifier(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}) {
  const query = ctx.tx.select().from(peoplePersonIdentifier)
    .where(and(eq(peoplePersonIdentifier.organizationId, ctx.organization.id), eq(peoplePersonIdentifier.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('person_identifier');
  return row;
}

type IdentifierRow = Awaited<ReturnType<typeof findIdentifier>>;

/** Finds, authorizes and checks the version of an identifier a command changes; a corrected row is never changed again. */
async function changing(ctx: CommandContext, id: Id): Promise<IdentifierRow> {
  const row = await findIdentifier(ctx, id, { lock: true });
  await authorizeAboutPerson(ctx, { capability: 'huvela.people.manage', personId: row.personId, classes: ['personal_identity'] });
  ctx.expectVersion(row.version);
  if (row.correctedAt !== null) throw refuse('domain_rule_violated', 'identifier_corrected');
  return row;
}

async function viewOf(ctx: OperationContext, id: Id): Promise<IdentifierView> {
  const row = await findIdentifier(ctx, id);
  const [view] = (await identifiersOf(ctx, { personId: row.personId, includeCorrected: true })).items.filter(item => item.id === id);
  if (!view) throw notFound('person_identifier');
  return view;
}

/** Adds an identifier to a Person. A unique value another Person holds is a conflict; nothing is written. */
export const addIdentifier = defineCommand('people.addIdentifier', async (ctx, input: IdentifierInput & { personId: Id }): Promise<IdentifierView> => {
  await findPerson(ctx, input.personId, { lock: true });
  await authorizeAboutPerson(ctx, { capability: 'huvela.people.manage', personId: input.personId, classes: ['personal_identity'] });
  const id = await insertIdentifier(ctx, input.personId, input);
  return viewOf(ctx, id);
});

/** Records that an identifier was checked against a document or a registry, now. */
export const verifyIdentifier = defineCommand('people.verifyIdentifier', async (ctx, input: { id: Id }): Promise<IdentifierView> => {
  const row = await changing(ctx, input.id);
  if (row.verifiedAt !== null) throw refuse('domain_rule_violated', 'identifier_verified');
  const verifiedAt = ctx.clock.now();
  await ctx.tx.update(peoplePersonIdentifier).set({ verifiedAt, version: row.version + 1 }).where(eq(peoplePersonIdentifier.id, row.id));
  await recordAuditEvent(ctx, {
    action: 'people.identifier.verified',
    subject: { kind: personIdentifierKind, id: row.id, personId: row.personId },
    changes: [{ table: peoplePersonIdentifier, id: row.id, fields: [{ column: peoplePersonIdentifier.verifiedAt, from: null, to: verifiedAt }] }],
  });
  return viewOf(ctx, row.id);
});

/** Ends an identifier's validity on a day (its last valid day): a passport that expired, a number replaced. */
export const endIdentifier = defineCommand('people.endIdentifier', async (ctx, input: { id: Id; on: LocalDate; reason?: string | null }): Promise<IdentifierView> => {
  const row = await changing(ctx, input.id);
  const on = LocalDate.parse(input.on);
  if (!validInterval(row.validFrom, on)) throw refuse('invalid_input', 'validity_order', ['on']);
  await ctx.tx.update(peoplePersonIdentifier).set({ validTo: on, version: row.version + 1 }).where(eq(peoplePersonIdentifier.id, row.id));
  await recordAuditEvent(ctx, {
    action: 'people.identifier.ended',
    subject: { kind: personIdentifierKind, id: row.id, personId: row.personId },
    ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
    changes: [{ table: peoplePersonIdentifier, id: row.id, fields: [{ column: peoplePersonIdentifier.validTo, from: row.validTo, to: on }] }],
  });
  return viewOf(ctx, row.id);
});

/**
 * Corrects a value that was recorded wrongly: the wrong row is kept, marked corrected, and a new
 * row holds the right value with the same validity, unverified. A reason is required; a value
 * another Person holds on a unique scheme is a conflict and nothing is written.
 */
export const correctIdentifier = defineCommand('people.correctIdentifier', async (ctx, input: { id: Id; value: string; scheme?: string | null; issuingCountry?: string | null; reason: string }): Promise<IdentifierView> => {
  const row = await changing(ctx, input.id);
  const reason = input.reason?.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const checked = await checkValue(ctx, { scheme: input.scheme ?? row.scheme, issuingCountry: input.issuingCountry ?? row.issuingCountry, value: input.value });
  if (checked.scheme === row.scheme && checked.issuingCountry === row.issuingCountry && checked.value === row.value) throw refuse('invalid_input', 'identifier_unchanged', ['value']);
  await place(ctx, row.personId, checked, row.id);
  const id = newId();
  const correctedAt = ctx.clock.now();
  await ctx.tx.update(peoplePersonIdentifier).set({ correctedAt, replacedById: id, version: row.version + 1 }).where(eq(peoplePersonIdentifier.id, row.id));
  try {
    await ctx.tx.insert(peoplePersonIdentifier).values({
      id,
      organizationId: ctx.organization.id,
      personId: row.personId,
      scheme: checked.scheme,
      issuingCountry: checked.issuingCountry,
      pack: checked.pack,
      value: checked.value,
      uniqueInOrganization: checked.unique,
      validFrom: row.validFrom,
      validTo: row.validTo,
      verifiedAt: null,
      source: row.source,
    });
  }
  catch (error) {
    if (isUniqueViolation(error)) throw unnamedConflict();
    throw error;
  }
  await recordAuditEvent(ctx, {
    action: 'people.identifier.corrected',
    subject: { kind: personIdentifierKind, id: row.id, personId: row.personId },
    reason,
    changes: [
      { table: peoplePersonIdentifier, id: row.id, fields: [{ column: peoplePersonIdentifier.correctedAt, from: null, to: correctedAt }] },
      { table: peoplePersonIdentifier, id, fields: [{ column: peoplePersonIdentifier.scheme, to: checked.scheme }, peoplePersonIdentifier.value] },
    ],
  });
  return viewOf(ctx, id);
});

const IDENTIFIER_COLUMNS = {
  identifierId: peoplePersonIdentifier.id,
  scheme: peoplePersonIdentifier.scheme,
  issuingCountry: peoplePersonIdentifier.issuingCountry,
  pack: peoplePersonIdentifier.pack,
  value: peoplePersonIdentifier.value,
  unique: peoplePersonIdentifier.uniqueInOrganization,
  validFrom: peoplePersonIdentifier.validFrom,
  validTo: peoplePersonIdentifier.validTo,
  verifiedAt: peoplePersonIdentifier.verifiedAt,
  source: peoplePersonIdentifier.source,
  correctedAt: peoplePersonIdentifier.correctedAt,
  replacedById: peoplePersonIdentifier.replacedById,
  identifierVersion: peoplePersonIdentifier.version,
};

interface IdentifierRead {
  readonly id: Id;
  readonly identifierId: Id | null;
  readonly [field: string]: unknown;
}

export interface IdentifiersView {
  readonly personId: Id;
  readonly on: LocalDate;
  readonly items: readonly IdentifierView[];
  /** `['value']` when the viewer may not read identifier values. */
  readonly hidden: readonly string[];
}

/**
 * The identifiers of a Person, through the access module: without `personal_identity` the rows
 * come without their values. Corrected rows only when asked. A Person outside the population is
 * `not_found`.
 */
export const identifiersOf = defineQuery('people.identifiers', async (ctx, input: { personId: Id; on?: LocalDate | null; includeCorrected?: boolean }): Promise<IdentifiersView> => {
  const on = input.on ? LocalDate.parse(input.on) : personToday(ctx);
  const rows = await readAboutPersons<IdentifierRead>(ctx, {
    capability: 'huvela.people.view',
    tables: peoplePersonIdentifier,
    describe: { personId: input.personId },
    query: ({ reached, access }) => ctx.tx.select({ id: peoplePerson.id, ...IDENTIFIER_COLUMNS, ...access })
      .from(peoplePerson)
      .leftJoin(peoplePersonIdentifier, and(
        eq(peoplePersonIdentifier.organizationId, peoplePerson.organizationId),
        eq(peoplePersonIdentifier.personId, peoplePerson.id),
        input.includeCorrected ? undefined : isNull(peoplePersonIdentifier.correctedAt),
      ))
      .where(and(eq(peoplePerson.organizationId, ctx.organization.id), eq(peoplePerson.id, input.personId), reached))
      .orderBy(asc(peoplePersonIdentifier.scheme), asc(peoplePersonIdentifier.createdAt)) as unknown as Promise<IdentifierRead[]>,
  });
  if (rows.length === 0) throw notFound('person');
  const items = rows.filter(row => row.identifierId).map((row): IdentifierView => {
    const value = row.value as string | undefined;
    const validFrom = (row.validFrom ?? null) as LocalDate | null;
    const validTo = (row.validTo ?? null) as LocalDate | null;
    const formatted = value === undefined ? undefined : formatValue(row.issuingCountry as string, row.scheme as string, value, on);
    return {
      id: row.identifierId as Id,
      personId: input.personId,
      scheme: row.scheme as string,
      schemeLabelKey: schemeLabelKey(row.issuingCountry as string, row.scheme as string, on),
      issuingCountry: row.issuingCountry as string,
      pack: row.pack as string,
      ...(value === undefined ? {} : { value, formatted }),
      unique: row.unique as boolean,
      validFrom,
      validTo,
      validity: validityOn({ validFrom, validTo }, on),
      verifiedAt: (row.verifiedAt ?? null) as Instant | null,
      source: row.source as IdentifierSource,
      correctedAt: (row.correctedAt ?? null) as Instant | null,
      replacedById: (row.replacedById ?? null) as Id | null,
      version: row.identifierVersion as number,
    };
  });
  return { personId: input.personId, on, items, hidden: rows[0]!.accessHidden.includes('value') ? ['value'] : [] };
});

/** The copy key of a scheme's name in the pack of the issuing country. */
function schemeLabelKey(issuingCountry: string, scheme: string, on: LocalDate): string {
  return identityFor(issuingCountry, on).port.schemes.find(item => item.code === scheme)?.labelKey ?? 'huvela.people.identity_persons.identifiers.other_scheme';
}

/** How the pack writes a stored value; the stored value itself when the pack no longer accepts it. */
function formatValue(issuingCountry: string, scheme: string, value: string, on: LocalDate): string {
  const checked = identityFor(issuingCountry, on).port.validateIdentifier(scheme, value, on);
  return checked.valid ? checked.formatted : value;
}

export interface IdentifierLookup {
  readonly scheme: string;
  readonly issuingCountry?: string | null;
  readonly value: string;
  /** Why the lookup is made, kept in the access log; default `identifier_lookup`. */
  readonly reason?: string | null;
}

/**
 * The Person holding exactly this identifier, among those the viewer reaches with
 * `personal_identity`, or `null`. A lookup that finds someone writes one access-log entry with its
 * reason. Nothing matches a partial value.
 */
export const findPersonByIdentifier = defineQuery('people.findByIdentifier', async (ctx, input: IdentifierLookup): Promise<{ readonly personId: Id; readonly displayName: string } | null> => {
  const issuingCountry = country(input.issuingCountry) ?? await defaultCountry(ctx);
  if (issuingCountry === null || !COUNTRY.test(issuingCountry)) return null;
  const on = personToday(ctx);
  const checked = identityFor(issuingCountry, on).port.validateIdentifier(input.scheme, (input.value ?? '').trim(), on);
  if (!checked.valid) return null;
  const rows = await readAboutPersons<{ id: Id; value: string }>(ctx, {
    capability: 'huvela.people.view',
    tables: peoplePersonIdentifier,
    reason: input.reason?.trim() || 'identifier_lookup',
    describe: { scheme: input.scheme, issuingCountry },
    query: ({ reached, access }) => ctx.tx.select({ id: peoplePerson.id, value: peoplePersonIdentifier.value, ...access })
      .from(peoplePersonIdentifier)
      .innerJoin(peoplePerson, and(eq(peoplePerson.organizationId, peoplePersonIdentifier.organizationId), eq(peoplePerson.id, peoplePersonIdentifier.personId)))
      .where(and(
        eq(peoplePersonIdentifier.organizationId, ctx.organization.id),
        eq(peoplePersonIdentifier.scheme, input.scheme),
        eq(peoplePersonIdentifier.issuingCountry, issuingCountry),
        eq(peoplePersonIdentifier.value, checked.value),
        isNull(peoplePersonIdentifier.correctedAt),
        reached,
      ))
      .limit(1) as unknown as Promise<{ id: Id; value: string }[]>,
  });
  const found = rows.find(row => !row.accessHidden.includes('value'));
  if (!found) return null;
  const names = await everydayNames(ctx, [found.id]);
  return { personId: found.id, displayName: names.get(found.id) ?? '' };
});
