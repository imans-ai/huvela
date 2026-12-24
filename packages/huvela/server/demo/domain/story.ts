/**
 * The shape of the shared demo story and how it is bound to one Organization.
 *
 * The story (`../story.ts`) is written once, with stable keys and dates as offsets from an anchor
 * date. Binding it to an Organization and an anchor gives every record its deterministic id (a
 * UUID v5 of the Organization and the key, so two demo Organizations never share a row id) and
 * every date its calendar value. Module seeds and the cast adapter of the people port read only
 * the bound story.
 */
import { type Id, deterministicId } from '../../kernel/ids';
import { LocalDate, type TimeZone } from '../../kernel/time';
import { fictionalCnpj, fictionalCpf, fictionalNif } from './numbers';

// ---------------------------------------------------------------------------------------------
// The story as written

/** A date relative to the anchor date: years, then months, then days are added in that order. */
export interface DateOffset {
  readonly years?: number;
  readonly months?: number;
  readonly days?: number;
}

export const PACKS = ['br', 'generic'] as const;
export type PackCode = (typeof PACKS)[number];

/** The relationship kinds of ADR 0014. An apprentice is an `employee` whose category the pack picks. */
export const RELATIONSHIP_KINDS = ['employee', 'intern', 'officer', 'contractor', 'external_worker'] as const;
export type RelationshipKind = (typeof RELATIONSHIP_KINDS)[number];

/** The personas who are a Person of the cast, each through one of their relationships. */
export const PERSONAS = ['administrator', 'hr_generalist', 'payroll_analyst', 'payroll_approver', 'manager', 'employee'] as const;
export type PersonaCode = (typeof PERSONAS)[number];

/**
 * The personas who are a Host User linked to no Person: the external payroll processor's contact,
 * for whom the directory is empty.
 */
export const UNLINKED_PERSONAS = ['processor'] as const;
export type UnlinkedPersonaCode = (typeof UNLINKED_PERSONAS)[number];

export interface TaxIdentifier {
  /** `cpf` and `cnpj` are Brazilian; `nif` is Portuguese. Values are unformatted strings. */
  readonly scheme: 'cpf' | 'cnpj' | 'nif';
  readonly value: string;
}

export interface StoryAddress {
  readonly street: string;
  readonly number: string;
  readonly district: string | null;
  /** A real city; the street is invented. */
  readonly city: string;
  /** The state (`SP`) or, outside Brazil, the district (`Lisboa`). */
  readonly subdivision: string;
  readonly postalCode: string;
  /** ISO 3166-1 alpha-2. */
  readonly country: string;
}

export interface StoryGroup {
  readonly key: string;
  readonly name: string;
  /** The e-mail domain of the group's work addresses (always under `.example`). */
  readonly emailDomain: string;
}

export interface StoryLegalEntity {
  readonly key: string;
  readonly legalName: string;
  readonly tradeName: string;
  /** ISO 3166-1 alpha-2. */
  readonly country: string;
  readonly pack: PackCode;
  /** ISO 4217. */
  readonly currency: string;
  readonly taxId: TaxIdentifier;
  readonly timeZone: string;
  readonly founded: DateOffset;
}

export interface StoryEstablishment {
  readonly key: string;
  readonly legalEntity: string;
  readonly name: string;
  readonly headOffice: boolean;
  /** The Establishment's own registration (a full CNPJ in Brazil, the company NIF in Portugal). */
  readonly taxId: TaxIdentifier;
  readonly address: StoryAddress;
  readonly timeZone: string;
  readonly opened: DateOffset;
}

export interface StoryWorkLocation {
  readonly key: string;
  readonly establishment: string;
  readonly name: string;
  readonly kind: 'office' | 'plant' | 'warehouse';
}

/** An organisational unit. Units span Legal Entities; the head is a relationship key, `null` when vacant. */
export interface StoryUnit {
  readonly key: string;
  readonly name: string;
  readonly parent: string | null;
  readonly head: string | null;
}

export interface StoryJob {
  readonly key: string;
  /** In Portuguese: the group is Brazilian. Official codes (CBO) come from the pack's dataset, never from the story. */
  readonly title: string;
  /** A Job that may also be held as a Function on top of another Job (the shift leader). */
  readonly usableAsFunction: boolean;
}

export interface StoryCostCentre {
  readonly key: string;
  readonly code: string;
  readonly name: string;
  readonly legalEntity: string;
}

export interface StoryExternalParty {
  readonly key: string;
  readonly kind: 'school' | 'staffing_agency' | 'training_entity' | 'contractor_company';
  readonly name: string;
  readonly country: string;
  readonly taxId: TaxIdentifier;
}

export interface PersonName {
  readonly given: string;
  readonly family: string;
}

export interface StoryPerson {
  readonly key: string;
  /** The name in civil documents. */
  readonly civilName: PersonName;
  /** The social name (nome social), which replaces the civil name everywhere except legal documents. */
  readonly socialName: PersonName | null;
  readonly birthDate: DateOffset;
  /** ISO 3166-1 alpha-2. */
  readonly nationality: string;
  readonly identifiers: readonly TaxIdentifier[];
  /** Always under `.example`. */
  readonly personalEmail: string;
  /** In a pattern no real line uses (area code `00`). */
  readonly personalPhone: string;
}

export interface CostShare {
  readonly costCentre: string;
  /** A decimal fraction as a string (`"0.6"`); the shares of a relationship add up to one. */
  readonly share: string;
}

export interface StoryRelationship {
  readonly key: string;
  readonly person: string;
  readonly legalEntity: string;
  readonly kind: RelationshipKind;
  /** A hint for the pack's Worker Category at seed time; the category itself is never in the story. */
  readonly categoryHint: 'apprentice' | null;
  /**
   * A hint for the pack's contract subtype at seed time: `trial`, an experience contract whose first
   * period ends on `end` and may be extended once. Never a pack's code in itself.
   */
  readonly contractHint: 'trial' | null;
  /** `null` for external workers, who hold no Job of the group. */
  readonly job: string | null;
  /** A Job held as a Function on top of `job` (the shift leaders). */
  readonly function: string | null;
  readonly unit: string;
  readonly establishment: string;
  readonly workLocation: string | null;
  /** A line manager set explicitly, overriding the unit head. Rare. */
  readonly manager: string | null;
  /** For contractors and external workers, who have no reporting line (ADR 0014). */
  readonly contractCoordinator: string | null;
  /** The school, agency, training entity or own company behind the relationship. */
  readonly externalParty: string | null;
  readonly start: DateOffset;
  /** The last day; `null` while open-ended. May lie in the future. */
  readonly end: DateOffset | null;
  readonly endReason: 'resignation' | 'dismissal_without_cause' | 'end_of_term' | 'group_transfer' | null;
  /** The relationship in another Legal Entity of the group this one continues. */
  readonly transferredFrom: string | null;
  /** Service recognised from an earlier date (a group transfer). */
  readonly recognisedServiceFrom: DateOffset | null;
  readonly costAllocation: readonly CostShare[];
  readonly schedule: 'office' | 'day_shift' | 'night_shift' | 'flexible';
  /** Always under the group's `.example` domain. */
  readonly workEmail: string;
  /** A hire still in preparation: the relationship stays a draft and is not employment yet. */
  readonly draft: boolean;
}

export interface StoryAbsence {
  readonly key: string;
  readonly relationship: string;
  readonly kind: 'sick_leave' | 'maternity_leave' | 'parental_leave' | 'unpaid_leave';
  readonly from: DateOffset;
  readonly to: DateOffset;
}

export interface StoryActingAppointment {
  readonly key: string;
  readonly unit: string;
  readonly relationship: string;
  readonly from: DateOffset;
  readonly to: DateOffset;
}

export interface StoryMovement {
  readonly key: string;
  readonly relationship: string;
  readonly type: 'transfer' | 'job_change' | 'promotion';
  readonly reasonClass: 'promotion' | 'lateral' | 'reorganization' | 'merit';
  readonly effective: DateOffset;
  /** `applied`: in force from `effective`; `pending`: waiting in an approver's Inbox. */
  readonly state: 'applied' | 'pending';
  /** The relationship that decides a pending Movement. */
  readonly approver: string | null;
  readonly to: {
    readonly unit?: string;
    readonly establishment?: string;
    readonly workLocation?: string;
    readonly job?: string;
  };
}

export interface StoryDottedLine {
  readonly key: string;
  readonly relationship: string;
  readonly to: string;
}

export interface StoryPersona {
  readonly key: PersonaCode;
  readonly relationship: string;
}

/** A persona who signs in as a Host User and is no Person of the cast. */
export interface StoryUnlinkedPersona {
  readonly key: UnlinkedPersonaCode;
  /** The Host User's name. */
  readonly name: string;
  /** Always under `.example`. */
  readonly email: string;
  /** Who they work for, outside the group. */
  readonly organisation: string;
}

/**
 * Who plays each named case of the session logs, so that every module seeding its part of a case
 * picks the same person. Each case is a different person.
 */
export interface StoryCases {
  readonly twoRelationships: readonly [string, string];
  readonly socialName: string;
  readonly rehire: readonly [string, string];
  readonly groupTransfer: readonly [string, string];
  readonly terminated: string;
  readonly futureTermination: string;
  /**
   * The software developer starting in three days, remote, confirmed. The hiring demo links them to
   * a Host User before the start so that "My hiring" shows; the hiring share seeds that link.
   */
  readonly preHire: string;
  readonly candidate: string;
  readonly pendingJobChange: string;
  readonly futureTransferToManaus: string;
  readonly intern: string;
  readonly apprentice: string;
  readonly contractorWithClassificationReview: string;
  readonly externalWorkers: readonly string[];
  readonly contractCoordinator: string;
  readonly quotaEligibility: string;
  readonly parentWithDependants: string;
  readonly sharedChildParents: readonly [string, string];
  readonly addressChangeSubmitted: string;
  readonly residencePermitExpiring: string;
  readonly visibilityRestriction: string;
  readonly mergeCandidates: readonly [string, string];
  readonly costSplit: string;
  readonly onLeave: readonly string[];
  readonly vacantHeadship: string;
  readonly actingManager: string;
  readonly nightWorker: string;
  /** Later pre-hires: the production operator for Manaus (starts in 9 days, a draft). */
  readonly preHireOperator: string;
  /** The analyst for Lisbon on the `generic` pack (starts in 35 days, a draft). `preHire` is the remote developer. */
  readonly preHireAnalyst: string;
  /** The confirmed intern who starts in five days, with a school and a fixed term. */
  readonly preHireIntern: string;
  /**
   * Hired 35 days before the anchor on a 45 + 45 day trial contract: `end` is the last day of the
   * first 45 days, so the Trial Review that decides the extension falls due within the week.
   */
  readonly recentHireOnTrial: string;
  /** The Curitiba employee of the undisclosed dismissal case. */
  readonly undisclosedDismissal: string;
}

export interface Story {
  readonly group: StoryGroup;
  readonly legalEntities: readonly StoryLegalEntity[];
  readonly establishments: readonly StoryEstablishment[];
  readonly workLocations: readonly StoryWorkLocation[];
  readonly units: readonly StoryUnit[];
  readonly jobs: readonly StoryJob[];
  readonly costCentres: readonly StoryCostCentre[];
  readonly externalParties: readonly StoryExternalParty[];
  readonly persons: readonly StoryPerson[];
  readonly relationships: readonly StoryRelationship[];
  readonly absences: readonly StoryAbsence[];
  readonly actingAppointments: readonly StoryActingAppointment[];
  readonly movements: readonly StoryMovement[];
  readonly dottedLines: readonly StoryDottedLine[];
  readonly personas: readonly StoryPersona[];
  readonly unlinkedPersonas: readonly StoryUnlinkedPersona[];
  readonly cases: StoryCases;
}

// ---------------------------------------------------------------------------------------------
// The story bound to an Organization and an anchor date

type Bound<T, Refs extends keyof T, Dates extends keyof T>
  = Omit<T, Refs | Dates> & { readonly id: Id } & { readonly [K in Dates]: T[K] extends DateOffset ? LocalDate : LocalDate | null };

export type DemoLegalEntity = Bound<StoryLegalEntity, never, 'founded'> & { readonly timeZone: TimeZone };
export type DemoEstablishment = Bound<StoryEstablishment, 'legalEntity', 'opened'> & { readonly legalEntityId: Id; readonly legalEntityKey: string; readonly timeZone: TimeZone };
export type DemoWorkLocation = Bound<StoryWorkLocation, 'establishment', never> & { readonly establishmentId: Id; readonly establishmentKey: string };
export type DemoUnit = Bound<StoryUnit, 'parent' | 'head', never> & {
  readonly parentId: Id | null;
  readonly parentKey: string | null;
  readonly headId: Id | null;
  readonly headKey: string | null;
};
export type DemoJob = Bound<StoryJob, never, never>;
export type DemoCostCentre = Bound<StoryCostCentre, 'legalEntity', never> & { readonly legalEntityId: Id; readonly legalEntityKey: string };
export type DemoExternalParty = Bound<StoryExternalParty, never, never>;
export type DemoPerson = Bound<StoryPerson, never, 'birthDate'>;

export interface DemoPlacement {
  readonly unitId: Id;
  readonly establishmentId: Id;
  readonly workLocationId: Id | null;
  readonly jobId: Id | null;
}

/** The fields of a relationship that refer to other records or dates, replaced by ids and calendar dates. */
type RelationshipReferences = 'person' | 'legalEntity' | 'job' | 'function' | 'unit' | 'establishment' | 'workLocation' | 'manager'
  | 'contractCoordinator' | 'externalParty' | 'start' | 'end' | 'transferredFrom' | 'recognisedServiceFrom' | 'costAllocation';

export interface DemoRelationship extends Omit<StoryRelationship, RelationshipReferences> {
  readonly id: Id;
  readonly personKey: string;
  readonly personId: Id;
  readonly legalEntityKey: string;
  readonly legalEntityId: Id;
  readonly jobId: Id | null;
  readonly functionId: Id | null;
  readonly unitId: Id;
  readonly establishmentId: Id;
  readonly workLocationId: Id | null;
  readonly managerId: Id | null;
  readonly contractCoordinatorId: Id | null;
  readonly externalPartyId: Id | null;
  readonly start: LocalDate;
  readonly end: LocalDate | null;
  readonly transferredFromId: Id | null;
  readonly recognisedServiceFrom: LocalDate | null;
  readonly costAllocation: readonly { readonly costCentreId: Id; readonly costCentreKey: string; readonly share: string }[];
}

export type DemoAbsence = Omit<StoryAbsence, 'relationship' | 'from' | 'to'> & { readonly id: Id; readonly relationshipId: Id; readonly relationshipKey: string; readonly from: LocalDate; readonly to: LocalDate };
export type DemoActingAppointment = Omit<StoryActingAppointment, 'unit' | 'relationship' | 'from' | 'to'> & {
  readonly id: Id;
  readonly unitId: Id;
  readonly relationshipId: Id;
  readonly from: LocalDate;
  readonly to: LocalDate;
};
export type DemoMovement = Omit<StoryMovement, 'relationship' | 'effective' | 'approver' | 'to'> & {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly relationshipKey: string;
  readonly effective: LocalDate;
  readonly approverId: Id | null;
  readonly to: Partial<Omit<DemoPlacement, 'jobId'>> & { readonly jobId?: Id };
};
export type DemoDottedLine = Omit<StoryDottedLine, 'relationship' | 'to'> & { readonly id: Id; readonly relationshipId: Id; readonly toId: Id };
export interface DemoPersona {
  readonly key: PersonaCode;
  readonly relationshipId: Id;
  readonly relationshipKey: string;
  readonly personId: Id;
}

/** The shared demo story bound to one Organization: what a module's demo seed receives. */
export interface DemoStory {
  /** The day every date of the story is relative to, captured once per Organization and stored. */
  readonly anchor: LocalDate;
  readonly group: StoryGroup;
  readonly legalEntities: readonly DemoLegalEntity[];
  readonly establishments: readonly DemoEstablishment[];
  readonly workLocations: readonly DemoWorkLocation[];
  readonly units: readonly DemoUnit[];
  readonly jobs: readonly DemoJob[];
  readonly costCentres: readonly DemoCostCentre[];
  readonly externalParties: readonly DemoExternalParty[];
  readonly persons: readonly DemoPerson[];
  readonly relationships: readonly DemoRelationship[];
  readonly absences: readonly DemoAbsence[];
  readonly actingAppointments: readonly DemoActingAppointment[];
  readonly movements: readonly DemoMovement[];
  readonly dottedLines: readonly DemoDottedLine[];
  readonly personas: readonly DemoPersona[];
  /** The personas linked to no Person: they have no id in the story, only their Host User. */
  readonly unlinkedPersonas: readonly StoryUnlinkedPersona[];
  /** The keys of the named cases (see `StoryCases`); resolve them with `id(key)` or the finders. */
  readonly cases: StoryCases;

  /**
   * The deterministic id of any key in this Organization. A module that adds its own records names
   * them under its own prefix (`approvals:route:default`), so its ids never collide with another's.
   */
  id(key: string): Id;
  /** The calendar date of an offset from the anchor. */
  date(offset: DateOffset): LocalDate;
  /** A fictional CPF, CNPJ or NIF for a key of the module's own, stable across runs. */
  fictionalCpf(key: string): string;
  fictionalCnpj(key: string, options?: { alphanumeric?: boolean }): string;
  fictionalNif(key: string, holder: 'person' | 'company'): string;

  /** The record of a story key; an unknown key throws, since the story is fixed. */
  legalEntity(key: string): DemoLegalEntity;
  establishment(key: string): DemoEstablishment;
  unit(key: string): DemoUnit;
  job(key: string): DemoJob;
  person(key: string): DemoPerson;
  relationship(key: string): DemoRelationship;
  persona(code: PersonaCode): DemoPersona;
  unlinkedPersona(code: UnlinkedPersonaCode): StoryUnlinkedPersona;
}

/** The date `offset` away from `anchor`. */
export function dateFrom(anchor: LocalDate, offset: DateOffset): LocalDate {
  const years = offset.years ? LocalDate.addYears(anchor, offset.years) : anchor;
  const months = offset.months ? LocalDate.addMonths(years, offset.months) : years;
  return offset.days ? LocalDate.addDays(months, offset.days) : months;
}

/**
 * The anchor of a new demo Organization: today, kept inside `coverage` so that every dated rule the
 * story touches has a dataset version.
 */
export function anchorWithin(today: LocalDate, coverage: { readonly from: LocalDate; readonly to: LocalDate }): LocalDate {
  if (LocalDate.compare(today, coverage.from) < 0) return coverage.from;
  if (LocalDate.compare(today, coverage.to) > 0) return coverage.to;
  return today;
}

/** The namespace of an Organization's demo ids. */
const namespaceOf = (organizationId: string) => `huvela-demo:${organizationId}`;

function finder<T extends { readonly key: string }>(records: readonly T[], what: string): (key: string) => T {
  const byKey = new Map(records.map(record => [record.key, record]));
  return (key) => {
    const found = byKey.get(key);
    if (!found) throw new TypeError(`The demo story has no ${what} "${key}"`);
    return found;
  };
}

/** Binds the story to an Organization and an anchor date. Pure: the same inputs give the same story. */
export function bindStory(story: Story, input: { readonly organizationId: string; readonly anchor: LocalDate }): DemoStory {
  const namespace = namespaceOf(input.organizationId);
  const id = (key: string) => deterministicId(namespace, key);
  const date = (offset: DateOffset) => dateFrom(input.anchor, offset);
  const dateOrNull = (offset: DateOffset | null) => (offset ? date(offset) : null);
  const idOrNull = (key: string | null) => (key ? id(key) : null);
  const relationshipKeys = new Map(story.relationships.map(item => [item.key, item]));

  const legalEntities = story.legalEntities.map(({ founded, timeZone, ...rest }) => ({
    ...rest, id: id(rest.key), founded: date(founded), timeZone: timeZone as TimeZone,
  }));
  const establishments = story.establishments.map(({ legalEntity, opened, timeZone, ...rest }) => ({
    ...rest, id: id(rest.key), legalEntityId: id(legalEntity), legalEntityKey: legalEntity, opened: date(opened), timeZone: timeZone as TimeZone,
  }));
  const workLocations = story.workLocations.map(({ establishment, ...rest }) => ({
    ...rest, id: id(rest.key), establishmentId: id(establishment), establishmentKey: establishment,
  }));
  const units = story.units.map(({ parent, head, ...rest }) => ({
    ...rest, id: id(rest.key), parentId: idOrNull(parent), parentKey: parent, headId: idOrNull(head), headKey: head,
  }));
  const jobs = story.jobs.map(job => ({ ...job, id: id(job.key) }));
  const costCentres = story.costCentres.map(({ legalEntity, ...rest }) => ({
    ...rest, id: id(rest.key), legalEntityId: id(legalEntity), legalEntityKey: legalEntity,
  }));
  const externalParties = story.externalParties.map(party => ({ ...party, id: id(party.key) }));
  const persons = story.persons.map(({ birthDate, ...rest }) => ({ ...rest, id: id(rest.key), birthDate: date(birthDate) }));
  const relationships = story.relationships.map(({
    person, legalEntity, job, function: functionKey, unit, establishment, workLocation, manager, contractCoordinator,
    externalParty, start, end, transferredFrom, recognisedServiceFrom, costAllocation, ...rest
  }) => ({
    ...rest,
    id: id(rest.key),
    personKey: person,
    personId: id(person),
    legalEntityKey: legalEntity,
    legalEntityId: id(legalEntity),
    jobId: idOrNull(job),
    functionId: idOrNull(functionKey),
    unitId: id(unit),
    establishmentId: id(establishment),
    workLocationId: idOrNull(workLocation),
    managerId: idOrNull(manager),
    contractCoordinatorId: idOrNull(contractCoordinator),
    externalPartyId: idOrNull(externalParty),
    start: date(start),
    end: dateOrNull(end),
    transferredFromId: idOrNull(transferredFrom),
    recognisedServiceFrom: dateOrNull(recognisedServiceFrom),
    costAllocation: costAllocation.map(share => ({ costCentreId: id(share.costCentre), costCentreKey: share.costCentre, share: share.share })),
  }));
  const absences = story.absences.map(({ relationship, from, to, ...rest }) => ({
    ...rest, id: id(rest.key), relationshipId: id(relationship), relationshipKey: relationship, from: date(from), to: date(to),
  }));
  const actingAppointments = story.actingAppointments.map(({ unit, relationship, from, to, ...rest }) => ({
    ...rest, id: id(rest.key), unitId: id(unit), relationshipId: id(relationship), from: date(from), to: date(to),
  }));
  const movements = story.movements.map(({ relationship, effective, approver, to, ...rest }) => ({
    ...rest,
    id: id(rest.key),
    relationshipId: id(relationship),
    relationshipKey: relationship,
    effective: date(effective),
    approverId: idOrNull(approver),
    to: {
      ...(to.unit ? { unitId: id(to.unit) } : {}),
      ...(to.establishment ? { establishmentId: id(to.establishment) } : {}),
      ...(to.workLocation ? { workLocationId: id(to.workLocation) } : {}),
      ...(to.job ? { jobId: id(to.job) } : {}),
    },
  }));
  const dottedLines = story.dottedLines.map(({ relationship, to, ...rest }) => ({
    ...rest, id: id(rest.key), relationshipId: id(relationship), toId: id(to),
  }));
  const personas = story.personas.map(persona => ({
    key: persona.key,
    relationshipId: id(persona.relationship),
    relationshipKey: persona.relationship,
    personId: id(relationshipKeys.get(persona.relationship)?.person ?? persona.relationship),
  }));

  const personaOf = new Map(personas.map(persona => [persona.key, persona]));
  return Object.freeze({
    anchor: input.anchor,
    group: story.group,
    legalEntities,
    establishments,
    workLocations,
    units,
    jobs,
    costCentres,
    externalParties,
    persons,
    relationships,
    absences,
    actingAppointments,
    movements,
    dottedLines,
    personas,
    unlinkedPersonas: story.unlinkedPersonas,
    cases: story.cases,
    id,
    date,
    fictionalCpf: (key: string) => fictionalCpf(key),
    fictionalCnpj: (key: string, options?: { alphanumeric?: boolean }) => fictionalCnpj(key, options),
    fictionalNif: (key: string, holder: 'person' | 'company') => fictionalNif(key, holder),
    legalEntity: finder(legalEntities, 'Legal Entity'),
    establishment: finder(establishments, 'Establishment'),
    unit: finder(units, 'unit'),
    job: finder(jobs, 'Job'),
    person: finder(persons, 'Person'),
    relationship: finder(relationships, 'Employment Relationship'),
    persona: (code: PersonaCode) => {
      const found = personaOf.get(code);
      if (!found) throw new TypeError(`The demo story has no persona "${code}"`);
      return found;
    },
    unlinkedPersona: (code: UnlinkedPersonaCode) => {
      const found = story.unlinkedPersonas.find(persona => persona.key === code);
      if (!found) throw new TypeError(`The demo story has no persona "${code}"`);
      return found;
    },
  });
}
