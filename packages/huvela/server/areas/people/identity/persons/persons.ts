/**
 * Persons (ADR 0014 item 1): creating one with a civil identity and optional Identifiers, changing
 * the civil identity, and the Person Record frame's query.
 *
 * A Person stores no type and no status. A Person with no relationship is reached only by an
 * Organization-wide Grant (or by themself), so creating one needs `huvela.people.manage` under such
 * a Grant; a group that creates a Person inside its own authorized command (drafting a
 * relationship, an import plan) calls `insertPerson`, and another area creates one through a
 * Person Source (`sources.ts`).
 */
import { and, eq, sql } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { DATA_CLASSES, type DataClass, isSensitiveDataClass } from '../../../../db/schema/columns';
import { linkedPersonOf } from '../../../../kernel/access';
import { recordAuditEvent } from '../../../../kernel/audit';
import { type CommandContext, defineCommand, defineQuery } from '../../../../kernel/http';
import { type Id, newId } from '../../../../kernel/ids';
import { defineNumberSeries, nextNumber } from '../../../../kernel/numbering';
import { publish } from '../../../../kernel/outbox';
import { type Instant, LocalDate } from '../../../../kernel/time';
import type { Origin } from '../../../../kernel/timeline';
import { type ChangeCivilIdentityInput, type CivilIdentityRead, type CivilIdentityValues, civilIdentity, civilIdentityNow, writeCivilIdentity } from './civil-identity';
import { initialsFrom } from './domain/names';
import { outsidePopulation, refuse } from './errors';
import { personCreated } from './events';
import { type IdentifierInput, insertIdentifier } from './identifiers';
import { defaultCountry, identityFor } from './identity';
import { personKind, personToday } from './kinds';
import { nameFor, preferredNamesOf } from './names';
import { findPerson, raiseVersion } from './person-rows';
import { type RecordBadge, type RecordViewer, recordBadgeSources, recordTabRules } from './ports';
import { authorizeAboutPerson, readAboutPersons } from './reach';
import { peopleCivilIdentity, peoplePerson } from './schema';
import { personCodeSetting, settingValue } from './settings';

/** The Person Code series: one count per Organization, `P000001`. */
export const personCodeSeries = defineNumberSeries({ code: 'people.person_code', format: 'P{seq:6}' });

export interface CreatePersonInput {
  /** A chosen id (the demo derives it from a story key); a new one otherwise. */
  readonly id?: Id | null;
  readonly civilIdentity: CivilIdentityValues & {
    /** The day the civil identity is known from; default: the birth date, else today. */
    readonly from?: LocalDate | null;
  };
  readonly identifiers?: readonly IdentifierInput[];
  /** The origin of the civil identity's first row: the Import Run of an Opening State. */
  readonly origin?: Origin;
}

export interface PersonCreated {
  readonly id: Id;
  readonly displayName: string;
  readonly personCode: string | null;
  readonly version: number;
}

/**
 * Creates a Person whose creation the caller authorized: the row (with a Person Code when the
 * setting is on), the civil identity and the identifiers, the audit event (with `reason`, when
 * given) and `people.person.created.v1`.
 */
export async function insertPerson(ctx: CommandContext, input: CreatePersonInput, options: { readonly reason?: string } = {}): Promise<PersonCreated> {
  const id = input.id ?? newId();
  const [taken] = await ctx.tx.select({ id: peoplePerson.id }).from(peoplePerson)
    .where(and(eq(peoplePerson.organizationId, ctx.organization.id), eq(peoplePerson.id, id)))
    .limit(1);
  if (taken) throw refuse('domain_rule_violated', 'person_exists');
  const personCode = await settingValue(ctx, personCodeSetting) ? await nextNumber(ctx, personCodeSeries, {}) : null;
  await ctx.tx.insert(peoplePerson).values({ id, organizationId: ctx.organization.id, personCode });
  await recordAuditEvent(ctx, {
    action: 'people.person.created',
    subject: { kind: personKind, id, personId: id },
    ...(options.reason ? { reason: options.reason } : {}),
    changes: [{ table: peoplePerson, id, fields: [{ column: peoplePerson.personCode, to: personCode }] }],
  });
  const values = input.civilIdentity;
  const from = values.from ? LocalDate.parse(values.from) : values.birthDate ? LocalDate.parse(values.birthDate) : personToday(ctx);
  await writeCivilIdentity(ctx, { personId: id, kind: 'change', from, values, ...(input.origin ? { origin: input.origin } : {}) });
  for (const identifier of input.identifiers ?? []) await insertIdentifier(ctx, id, identifier);
  await publish(ctx, personCreated, { subject: { kind: personKind, id }, data: { personId: id } });
  const [names] = await ctx.tx.select({ shortName: peopleCivilIdentity.shortName }).from(peoplePerson)
    .innerJoin(peopleCivilIdentity, civilIdentityNow(personToday(ctx)))
    .where(and(eq(peoplePerson.organizationId, ctx.organization.id), eq(peoplePerson.id, id)));
  return { id, displayName: names?.shortName ?? '', personCode, version: 1 };
}

/**
 * Creates a Person with a civil identity and optional Identifiers. No type or status is stored. A
 * unique identifier another Person holds is a conflict, and nothing is created.
 */
export const createPerson = defineCommand('people.createPerson', async (ctx, input: CreatePersonInput): Promise<PersonCreated> => {
  await authorizeAboutPerson(ctx, { capability: 'huvela.people.manage', personId: input.id ?? newId(), classes: ['personal_identity'] });
  return insertPerson(ctx, input);
});

/**
 * Changes the civil identity from a date, or corrects what was recorded from a date (with a
 * reason, the earlier value kept as history). Send the Person's version.
 */
export const changeCivilIdentity = defineCommand('people.changeCivilIdentity', async (ctx, input: ChangeCivilIdentityInput): Promise<CivilIdentityRead> => {
  const row = await findPerson(ctx, input.personId, { lock: true });
  await authorizeAboutPerson(ctx, { capability: 'huvela.people.manage', personId: input.personId, classes: ['personal_identity'] });
  ctx.expectVersion(row.version);
  await writeCivilIdentity(ctx, { personId: row.id, kind: input.kind, from: input.from, values: input.values, reason: input.reason });
  await raiseVersion(ctx, row);
  return civilIdentity(ctx, { personId: row.id, on: input.from });
});

/** The classes a record's tabs may rely on; sensitive classes are never probed (a probe would be logged as a read). */
const PROBED_CLASSES = DATA_CLASSES.filter(item => !isSensitiveDataClass(item));
const probeKey = (dataClass: DataClass) => `probe_${dataClass}`;

/** The header of the Person Record. */
export interface PersonHeader {
  readonly id: Id;
  /** The `everyday` name. */
  readonly displayName: string;
  readonly formalName: string | null;
  readonly initials: string;
  readonly personCode: string | null;
  readonly createdAt: Instant;
  readonly version: number;
  /** Set once a merge absorbed this Person. */
  readonly mergedIntoId: Id | null;
  /** The pack serving the Person's identity, and whether it checks nothing statutory ("records only"). */
  readonly pack: string;
  readonly recordsOnly: boolean;
  readonly badges: readonly RecordBadge[];
}

export interface PersonRecordView {
  readonly person: PersonHeader;
  /** The ids of the tabs the viewer may open, in no particular order (the client orders them). */
  readonly tabs: readonly string[];
  /** Whether the viewer is this Person. */
  readonly self: boolean;
  /** The non-sensitive Data Classes the viewer reads about this Person. */
  readonly classes: readonly DataClass[];
}

interface HeaderRow {
  readonly id: Id;
  readonly [field: string]: unknown;
}

/**
 * The Person Record frame: the header and the tabs the viewer may open, each tab's registered rule
 * deciding. A Person outside the viewer's population is the no-access state (`no_access`), a Person
 * that does not exist `not_found`.
 */
export const personRecord = defineQuery('people.personRecord', async (ctx, input: { personId: Id }): Promise<PersonRecordView> => {
  const on = personToday(ctx);
  const probes = Object.fromEntries(PROBED_CLASSES.map(item => [probeKey(item), sql<number>`1`]));
  const rows = await readAboutPersons<HeaderRow>(ctx, {
    capability: 'huvela.people.view',
    tables: [peoplePerson, peopleCivilIdentity],
    fields: Object.fromEntries(PROBED_CLASSES.map(item => [probeKey(item), [item]])),
    describe: { personId: input.personId },
    query: ({ reached, access }) => ctx.tx.select({
      id: peoplePerson.id,
      personCode: peoplePerson.personCode,
      createdAt: peoplePerson.createdAt,
      version: peoplePerson.version,
      mergedIntoId: peoplePerson.mergedIntoId,
      shortName: peopleCivilIdentity.shortName,
      formalName: peopleCivilIdentity.formalName,
      sortName: peopleCivilIdentity.sortName,
      ...probes,
      ...access,
    }).from(peoplePerson)
      .leftJoin(peopleCivilIdentity, civilIdentityNow(on))
      .where(and(eq(peoplePerson.organizationId, ctx.organization.id), eq(peoplePerson.id, input.personId), reached)) as unknown as Promise<HeaderRow[]>,
  });
  const row = rows[0];
  if (!row) {
    await findPerson(ctx, input.personId);
    throw outsidePopulation();
  }
  const classes = PROBED_CLASSES.filter(item => !row.accessHidden.includes(probeKey(item)));
  const self = (await linkedPersonOf(ctx)) === row.id;
  const viewer: RecordViewer = { personId: row.id, classes, self, can: permission => ctx.can(permission as PermissionCode) };
  const tabs: string[] = [];
  for (const rule of recordTabRules()) if (await rule.visible(ctx, viewer)) tabs.push(rule.id);
  const badges: RecordBadge[] = [];
  for (const source of recordBadgeSources()) badges.push(...await source.badges(ctx, viewer));
  const stored = row.shortName ? { shortName: row.shortName as string, formalName: row.formalName as string, sortName: row.sortName as string } : null;
  const preferred = (await preferredNamesOf(ctx, [row.id])).get(row.id);
  const displayName = stored ? nameFor(stored, preferred, 'everyday') : '';
  const serving = identityFor(await defaultCountry(ctx), on);
  return {
    person: {
      id: row.id,
      displayName,
      formalName: stored?.formalName ?? null,
      initials: initialsFrom(displayName),
      personCode: (row.personCode ?? null) as string | null,
      createdAt: row.createdAt as Instant,
      version: row.version as number,
      mergedIntoId: (row.mergedIntoId ?? null) as Id | null,
      pack: serving.pack,
      recordsOnly: serving.recordsOnly,
      badges,
    },
    tabs,
    self,
    classes,
  };
});

/** The built-in tabs: Overview for whoever opens the record, Personal for a reader of `personal_identity`. */
export const OVERVIEW_TAB = 'identity-persons.overview';
export const PERSONAL_TAB = 'identity-persons.personal';
