/**
 * Ports declared by operation group `identity/persons` of the `people` area. Re-exported by the
 * area's `ports.ts`, the file Country Packs import.
 *
 * - The `people.identity` Country Pack port, declared here in full: identifier schemes, `pack_data`
 *   schemas per field group with their `upgrade`, dependant relations and exclusive purposes,
 *   statutory declaration fields and their code tables, required person fields per trigger, and the
 *   functions `validateIdentifier` and `renderName`. Each operation group reads the parts it owns
 *   (field groups, dependants and declarations, requirements); the `br` pack implements it for
 *   Brazil.
 * - The registries through which other operation groups extend what this group serves, without
 *   editing it: how a Person is reached by access (`registerPersonReach`, relationships add theirs),
 *   Person Record tabs' visibility and header badges, people-list filters, worklists and columns,
 *   the People settings keys, preferred names and contact signals for duplicates.
 *
 * Registries are filled from composition files at boot; each `register*` returns its
 * unregistration, for tests.
 */
import type { SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { z } from 'zod';
import type { DataClass } from '../../../../db/schema/columns';
import { type DatasetPin, definePort } from '../../../../kernel/country';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { LocalDate } from '../../../../kernel/time';

// ---------------------------------------------------------------------------------------------
// The `people.identity` pack port

/** One identifier scheme of a pack (CPF in Brazil; free-text schemes in `generic`). */
export interface IdentifierScheme {
  /** The pack's code, stored on the row (`cpf`, `tax_id`). */
  readonly code: string;
  readonly labelKey: string;
  /** Unique per Organization on the normalised value, verified or not (a partial unique index). */
  readonly unique: boolean;
  /** The scheme a relationship's confirmation requires; at most one per pack. */
  readonly primary: boolean;
}

/** The result of validating a value of a scheme on a date, with what the pack used to decide. */
export type IdentifierValidation
  = | { readonly valid: true; readonly value: string; readonly formatted: string; readonly checkDigits: boolean; readonly used: readonly DatasetPin[] }
    | { readonly valid: false; readonly reason: 'unknown_scheme' | 'format' | 'check_digits'; readonly used: readonly DatasetPin[] };

/** The field groups of a Person that may carry pack fields. */
export const PERSON_FIELD_GROUPS = ['civil_identity', 'contact', 'address', 'emergency_contact', 'immigration', 'profile'] as const;
export type PersonFieldGroup = (typeof PERSON_FIELD_GROUPS)[number];

/** One pack field of a field group's `pack_data`. */
export interface PackField {
  readonly code: string;
  readonly labelKey: string;
  readonly type: 'text' | 'date' | 'code';
  /** For `code`: the code table it takes values from. */
  readonly codes?: readonly { readonly code: string; readonly labelKey: string }[];
}

/**
 * The schema of a field group's `pack_data` for one pack. A stored row records the version it was
 * written with; a newer version ships `upgrade`, which turns an older row's data into its shape.
 */
export interface PackDataSchema {
  readonly group: PersonFieldGroup;
  readonly version: number;
  readonly fields: readonly PackField[];
  /** Validates the data of this version: issues name the field, empty when valid. */
  check(data: Readonly<Record<string, unknown>>): readonly { readonly field: string; readonly labelKey: string }[];
  upgrade(fromVersion: number, data: Readonly<Record<string, unknown>>): Record<string, unknown>;
}

/** What a pack requires of a Person when something happens (`relationship_confirmation`). */
export interface RequiredPersonFields {
  readonly trigger: string;
  readonly group: PersonFieldGroup | 'identifiers';
  /** Field codes, or, for `identifiers`, the scheme codes that must be held. */
  readonly fields: readonly string[];
}

/** The names `renderName` receives: the civil identity's. */
export interface NameInput {
  readonly legalName: string;
  readonly givenNames: string | null;
  readonly familyNames: string | null;
  readonly socialName: string | null;
}

/** A Statutory Declaration field of a pack and its code table. */
export interface DeclarationField {
  readonly code: string;
  readonly labelKey: string;
  readonly codes: readonly { readonly code: string; readonly labelKey: string }[];
  /**
   * The code a "prefer not to say" answer is recorded as, when the official table has one (Brazil:
   * race `6`, "Não informado"); `null` or left out when the field takes no such answer.
   */
  readonly declinedCode?: string | null;
}

export interface PeopleIdentityPort {
  readonly schemes: readonly IdentifierScheme[];
  /** Whether the Organization chooses which scheme is primary and unique (the `generic` pack's free-text schemes). */
  readonly organizationChoosesPrimary: boolean;
  readonly packData: readonly PackDataSchema[];
  /** The relations a Dependant may have to the Person. */
  readonly dependantRelations: readonly { readonly code: string; readonly labelKey: string }[];
  /** Designation purposes only one Person may claim for the same Dependant. */
  readonly exclusivePurposes: readonly string[];
  /** Statutory Declaration fields and their code tables. */
  readonly declarationFields: readonly DeclarationField[];
  readonly requiredFields: readonly RequiredPersonFields[];
  /** Normalises and validates a value of one of `schemes` on a fact date. */
  validateIdentifier(scheme: string, value: string, date: LocalDate): IdentifierValidation;
  /** The legal rendering of a name on a date: the civil name, with the social name where the layout carries it. */
  renderName(person: NameInput, purpose: 'legal', date: LocalDate): { readonly name: string; readonly socialName: string | null; readonly used: readonly DatasetPin[] };
}

export const peopleIdentityPort = definePort<PeopleIdentityPort>({
  name: 'people.identity',
  statutory: false,
  labelKey: 'huvela.people.identity_persons.ports.identity',
});

// ---------------------------------------------------------------------------------------------
// Registries

function registry<T extends { readonly id: string }>(what: string) {
  const entries = new Map<string, T>();
  return {
    register(entry: T): () => void {
      const taken = entries.get(entry.id);
      if (taken && taken !== entry) throw new TypeError(`${what} ${entry.id} is registered twice`);
      entries.set(entry.id, entry);
      return () => {
        if (entries.get(entry.id) === entry) entries.delete(entry.id);
      };
    },
    get: (id: string): T | undefined => entries.get(id),
    list: (): readonly T[] => [...entries.values()],
  };
}

/**
 * How a Person is reached by the access module (ADR 0014 item 7): rows of `(person_id,
 * relationship_id, legal_entity_id, unit_id)` from one source. This group always contributes one
 * row per Person with no relationship (an Organization-wide Grant or the self rule reaches it); the
 * relationships group adds one row per relationship, so that a Grant over a Legal Entity or a unit,
 * or a reporting line, reaches the Person through one qualifying relationship. Another area adds
 * rows of its own source (one per Candidacy, with the Opening's Legal Entity and unit). `source`
 * returns a `select` of exactly those four columns, in that order, for this Organization; `unit_id`
 * is the row's own unit (null for the people area's rows, reached through placement).
 *
 * `via` names the source (`<module folder>.<snake_case>`; `people.person` for both of the people
 * area's sources, `PEOPLE_REACH_VIA`): the access module lets a capability reach a row only when it
 * travels through the row's source (`registerCapability(…, { travelsVia })`).
 */
export interface PersonReach {
  readonly id: string;
  readonly via: string;
  source(ctx: OperationContext): SQL;
}
const reaches = registry<PersonReach>('Person reach');
export const registerPersonReach = (reach: PersonReach) => reaches.register(reach);
export const personReaches = () => reaches.list();

/** What a tab's visibility rule knows about the viewer and the Person. */
export interface RecordViewer {
  readonly personId: Id;
  /** The Data Classes the viewer reads about this Person. */
  readonly classes: readonly DataClass[];
  /** Whether the viewer is the Person. */
  readonly self: boolean;
  can(permission: string): boolean;
}

/**
 * A tab of the Person Record, server side: the rule that decides whether the record query lists it.
 * The client group registers the component under the same id (`registerRecordTab`).
 */
export interface RecordTabRule {
  /** `<group>.<name>`, the same id as the client contribution. */
  readonly id: string;
  visible(ctx: OperationContext, viewer: RecordViewer): boolean | Promise<boolean>;
}
const tabs = registry<RecordTabRule>('Person Record tab');
export const registerRecordTabRule = (rule: RecordTabRule) => tabs.register(rule);
export const recordTabRules = () => tabs.list();

/** A badge of the Person Record's header (roles, a restriction), contributed by the group that knows it. */
export interface RecordBadge {
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
  readonly color: 'neutral' | 'info' | 'success' | 'warning' | 'error';
}
export interface RecordBadgeSource {
  readonly id: string;
  badges(ctx: OperationContext, viewer: RecordViewer): Promise<readonly RecordBadge[]>;
}
const badges = registry<RecordBadgeSource>('Person Record badge source');
export const registerRecordBadges = (source: RecordBadgeSource) => badges.register(source);
export const recordBadgeSources = () => badges.list();

interface PersonPhotoSource {
  readonly id: string;
  urls(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlyMap<Id, string>>;
}
const photos = registry<PersonPhotoSource>('Person photo source');
export const registerPersonPhotos = (source: PersonPhotoSource) => photos.register(source);
export const personPhotoSources = () => photos.list();

/**
 * A filter of the specialist people list: a condition on the Person id column for the value the
 * list's control sent. The client group registers the control under the same id (`registerPeopleFilter`).
 */
export interface PeopleListFilter {
  readonly id: string;
  condition(ctx: OperationContext, input: { readonly value: string; readonly person: AnyPgColumn }): SQL | Promise<SQL>;
}
const filters = registry<PeopleListFilter>('People-list filter');
export const registerPeopleListFilter = (filter: PeopleListFilter) => filters.register(filter);
export const peopleListFilter = (id: string) => filters.get(id);

/** A worklist of the specialist people list (unconfirmed starts, terms ending): a condition on the Person id column. */
export interface PeopleListWorklist {
  readonly id: string;
  condition(ctx: OperationContext, input: { readonly person: AnyPgColumn }): SQL | Promise<SQL>;
}
const worklists = registry<PeopleListWorklist>('People-list worklist');
export const registerPeopleListWorklist = (worklist: PeopleListWorklist) => worklists.register(worklist);
export const peopleListWorklist = (id: string) => worklists.get(id);

/**
 * A column of the specialist people list: values for the Persons of one page, read through the
 * contributing group's own entry point (so its access rules apply). The client group registers the
 * cell under the same id (`registerPeopleColumn`).
 */
export interface PeopleListColumn {
  readonly id: string;
  values(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlyMap<Id, unknown>>;
}
const columns = registry<PeopleListColumn>('People-list column');
export const registerPeopleListColumn = (column: PeopleListColumn) => columns.register(column);
export const peopleListColumns = () => columns.list();

/**
 * A key of the `people` area's Organization settings: declared once by the operation group that
 * owns it (`<group>.<name>`), with its shape and default. Read and changed through this group's
 * settings queries; a key nobody declared is refused.
 */
export interface PeopleSetting<T = unknown> {
  readonly id: string;
  readonly labelKey: string;
  readonly schema: z.ZodType<T>;
  readonly defaultValue: T;
}
export function definePeopleSetting<T>(setting: PeopleSetting<T>): PeopleSetting<T> {
  if (!/^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/.test(setting.id)) throw new TypeError(`A People setting is named <group>.<name>, not "${setting.id}"`);
  return Object.freeze({ ...setting });
}
const settings = registry<PeopleSetting>('People setting');
export const registerPeopleSetting = <T>(setting: PeopleSetting<T>) => settings.register(setting as PeopleSetting);
export const peopleSettingDeclaration = (id: string) => settings.get(id);
export const peopleSettingDeclarations = () => settings.list();

/** The preferred names of Persons (the profile's), for the `everyday` and `initials` names. */
export interface PreferredNameSource {
  readonly id: string;
  preferredNames(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlyMap<Id, string>>;
}
const preferred = registry<PreferredNameSource>('Preferred name source');
export const registerPreferredNames = (source: PreferredNameSource) => preferred.register(source);
export const preferredNameSources = () => preferred.list();

/**
 * Contact signals for duplicate candidates (the contact group's personal e-mails and phones): the
 * values of some Persons, and the Persons holding any of some values.
 */
export interface ContactSignalSource {
  readonly id: string;
  contactsOf(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlyMap<Id, { readonly emails: readonly string[]; readonly phones: readonly string[] }>>;
  personsWith(ctx: OperationContext, input: { readonly emails: readonly string[]; readonly phones: readonly string[] }): Promise<readonly Id[]>;
}
const contacts = registry<ContactSignalSource>('Contact signal source');
export const registerContactSignals = (source: ContactSignalSource) => contacts.register(source);
export const contactSignalSources = () => contacts.list();

/**
 * Persons whose name a screen outside the Directory must not show to this viewer (a Visibility
 * Restriction): `personNames` leaves their names out and lists them as restricted, and the chip
 * shows the restriction placeholder. `displayNames` (notifications, kernel modules) is not veiled.
 */
export interface NameVeil {
  readonly id: string;
  veiled(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlySet<Id>>;
}
const veils = registry<NameVeil>('Name veil');
export const registerNameVeil = (veil: NameVeil) => veils.register(veil);
export const nameVeils = () => veils.list();
