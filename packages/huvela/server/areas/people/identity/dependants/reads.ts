/**
 * Reading Dependants and their Designations, always through the access module (Person-level class
 * `personal_identity`, ADR 0014 item 7): HR through one qualifying relationship of the Person, the
 * person themself through the self rule. A manager reads none of it: the rows come back with every
 * personal field removed, and are dropped. A Dependant is never returned as a Person.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { linkedPersonOf } from '../../../../kernel/access';
import { HuvelaError } from '../../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import { getLegalEntity } from '../../../../kernel/structure';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { relationshipsOf } from '../../relationships/core/reads';
import { reachesPerson, readAboutPersons } from '../persons/reach';
import { peoplePerson } from '../persons/schema';
import {
  type DesignationSpan, type DisposalProposal, type EvidenceStatus, type ValidityOn, dependantDisposal, evidenceStatus, isMinor, validityOn,
} from './domain/dependants';
import { notFound } from './errors';
import { dependantsToday } from './kinds';
import { designationPurpose } from './ports';
import { availablePurposes, dependantRules } from './rows';
import {
  type DesignationScope, type DesignationState, type ProposalState, peopleDependant, peopleDependantDesignation,
} from './schema';

/** One Designation as read. `data` is absent for a reader without `personal_identity`. */
export interface DesignationView {
  readonly id: Id;
  readonly dependantId: Id;
  readonly purpose: string;
  readonly purposeLabelKey: string;
  readonly scope: DesignationScope;
  readonly legalEntityId: Id;
  readonly relationshipId: Id | null;
  readonly validFrom: LocalDate;
  readonly validTo: LocalDate | null;
  readonly validity: ValidityOn;
  readonly state: DesignationState;
  readonly data?: Readonly<Record<string, string>>;
  readonly evidence: readonly Id[];
  readonly evidenceDueOn: LocalDate | null;
  readonly evidenceStatus: EvidenceStatus;
  readonly approvalCaseId: Id | null;
  readonly version: number;
}

/** One Dependant as read, with its Designations. */
export interface DependantView {
  readonly id: Id;
  readonly personId: Id;
  readonly name: string;
  readonly birthDate: LocalDate | null;
  readonly relation: string;
  readonly relationLabelKey: string;
  readonly identifier: { readonly scheme: string; readonly country: string; readonly value: string } | null;
  readonly linkedPersonId: Id | null;
  /** Under the age of majority on the reading date: kept out of the Directory and of analytics. */
  readonly minor: boolean;
  readonly state: ProposalState;
  /** Proposed by the person themself. */
  readonly proposedBySelf: boolean;
  readonly approvalCaseId: Id | null;
  readonly version: number;
  readonly designations: readonly DesignationView[];
  /** Whether it is proposed for disposal (no Designation for 90 days). */
  readonly disposal: DisposalProposal;
}

export interface PurposeOption {
  readonly key: string;
  readonly labelKey: string;
  readonly relations: readonly string[];
  readonly fields: readonly { readonly code: string; readonly labelKey: string; readonly type: 'text' | 'date' | 'code'; readonly required: boolean; readonly codes: readonly { readonly code: string; readonly labelKey: string }[] }[];
  readonly evidenceRequired: boolean;
}

export interface DependantsView {
  readonly personId: Id;
  readonly on: LocalDate;
  readonly items: readonly DependantView[];
  /** What the forms offer: the serving pack's relations and the purposes this Organization may designate for. */
  readonly relations: readonly { readonly code: string; readonly labelKey: string }[];
  readonly purposes: readonly PurposeOption[];
  readonly pack: string;
  /** Where a Designation may be scoped: the Person's relationships that are not cancelled, with their Legal Entity's name. */
  readonly scopes: readonly ScopeOption[];
}

export interface ScopeOption {
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly legalEntityName: string;
  readonly registrationNumber: string | null;
  readonly start: LocalDate;
  readonly end: LocalDate | null;
}

const DEPENDANT_COLUMNS = {
  dependantId: peopleDependant.id,
  dependantCreatedAt: peopleDependant.createdAt,
  name: peopleDependant.name,
  birthDate: peopleDependant.birthDate,
  relation: peopleDependant.relation,
  identifierScheme: peopleDependant.identifierScheme,
  identifierCountry: peopleDependant.identifierCountry,
  identifierValue: peopleDependant.identifierValue,
  linkedPersonId: peopleDependant.linkedPersonId,
  state: peopleDependant.state,
  proposedBy: peopleDependant.proposedBy,
  approvalCaseId: peopleDependant.approvalCaseId,
  dependantVersion: peopleDependant.version,
};

const DESIGNATION_COLUMNS = {
  designationId: peopleDependantDesignation.id,
  dependantId: peopleDependantDesignation.dependantId,
  purpose: peopleDependantDesignation.purpose,
  scope: peopleDependantDesignation.scope,
  legalEntityId: peopleDependantDesignation.legalEntityId,
  relationshipId: peopleDependantDesignation.relationshipId,
  validFrom: peopleDependantDesignation.validFrom,
  validTo: peopleDependantDesignation.validTo,
  state: peopleDependantDesignation.state,
  data: peopleDependantDesignation.data,
  evidence: peopleDependantDesignation.evidence,
  evidenceDueOn: peopleDependantDesignation.evidenceDueOn,
  approvalCaseId: peopleDependantDesignation.approvalCaseId,
  designationVersion: peopleDependantDesignation.version,
};

/** Internal purpose check. The consuming area authorises its own relationship before calling. */
export const activeDesignationFacts = defineQuery('people.activeDesignationFacts', async (ctx, input: {
  id: Id; personId: Id; relationshipId: Id; legalEntityId: Id; purpose: string; on: LocalDate;
}) => {
  const d = peopleDependantDesignation;
  const p = peopleDependant;
  const [row] = await ctx.tx.select({ relationshipId: d.relationshipId, validFrom: d.validFrom, validTo: d.validTo, dependantId: p.id, birthDate: p.birthDate }).from(d)
    .innerJoin(p, and(eq(p.organizationId, d.organizationId), eq(p.id, d.dependantId)))
    .where(and(eq(d.organizationId, ctx.organization.id), eq(d.id, input.id), eq(p.personId, input.personId), eq(d.legalEntityId, input.legalEntityId),
      eq(d.purpose, input.purpose), eq(d.state, 'active'), eq(p.state, 'active')));
  return row && (row.relationshipId === null || row.relationshipId === input.relationshipId) && validityOn(row, input.on) === 'in_force'
    ? { dependantId: row.dependantId, birthDate: row.birthDate }
    : null;
});

export const activeDesignation = defineQuery('people.activeDesignation', async (ctx, input: Parameters<typeof activeDesignationFacts>[1]) =>
  Boolean(await activeDesignationFacts(ctx, input)));

interface Read {
  readonly id: Id;
  readonly [field: string]: unknown;
}

/** The date part of an instant, for the day a Dependant was recorded. */
const dayOf = (instant: unknown): LocalDate => LocalDate.parse(String(instant).slice(0, 10));

function designationView(row: Read, on: LocalDate): DesignationView {
  const purpose = designationPurpose(row.purpose as string);
  const evidence = (row.evidence ?? []) as readonly Id[];
  const evidenceDueOn = (row.evidenceDueOn ?? null) as LocalDate | null;
  const validFrom = row.validFrom as LocalDate;
  const validTo = (row.validTo ?? null) as LocalDate | null;
  return {
    id: row.designationId as Id,
    dependantId: row.dependantId as Id,
    purpose: row.purpose as string,
    purposeLabelKey: purpose?.labelKey ?? 'huvela.people.identity_dependants.purposes.unknown',
    scope: row.scope as DesignationScope,
    legalEntityId: row.legalEntityId as Id,
    relationshipId: (row.relationshipId ?? null) as Id | null,
    validFrom,
    validTo,
    validity: validityOn({ validFrom, validTo }, on),
    state: row.state as DesignationState,
    ...(row.data === undefined ? {} : { data: row.data as Readonly<Record<string, string>> }),
    evidence,
    evidenceDueOn,
    evidenceStatus: row.state === 'active' ? evidenceStatus({ evidenceDueOn, evidenceCount: evidence.length }, on) : 'none_owed',
    approvalCaseId: (row.approvalCaseId ?? null) as Id | null,
    version: row.designationVersion as number,
  };
}

/** The applied spans of a Dependant's Designations, for the retention and disposal rules. */
export function spansOf(designations: readonly Pick<DesignationView, 'state' | 'validFrom' | 'validTo' | 'purpose'>[]): DesignationSpan[] {
  return designations
    .filter(item => item.state === 'active' || item.state === 'cancelled')
    .map(item => ({
      validFrom: item.validFrom,
      validTo: item.validTo,
      applied: item.state === 'active',
      retentionMonths: designationPurpose(item.purpose)?.retentionMonths ?? null,
    }));
}

/**
 * The Dependants of Persons (all of one Person, or every Person the viewer reaches when `personId`
 * is null) with their Designations. Rows whose personal fields the viewer may not read are dropped.
 */
async function readDependants(ctx: OperationContext, input: { capability: PermissionCode; personId: Id | null; on: LocalDate }): Promise<DependantView[]> {
  const rules = await dependantRules(ctx, input.on);
  const personFilter = input.personId ? eq(peoplePerson.id, input.personId) : undefined;
  const dependants = await readAboutPersons<Read>(ctx, {
    capability: input.capability,
    tables: peopleDependant,
    describe: input.personId ? { personId: input.personId } : { query: 'people.dependants' },
    query: ({ reached, access }) => ctx.tx.select({ id: peoplePerson.id, ...DEPENDANT_COLUMNS, ...access })
      .from(peoplePerson)
      .innerJoin(peopleDependant, and(eq(peopleDependant.organizationId, peoplePerson.organizationId), eq(peopleDependant.personId, peoplePerson.id)))
      .where(and(eq(peoplePerson.organizationId, ctx.organization.id), personFilter, reached))
      .orderBy(asc(peopleDependant.createdAt), asc(peopleDependant.id)) as unknown as Promise<Read[]>,
  });
  const visible = dependants.filter(row => !row.accessHidden.includes('name'));
  if (visible.length === 0) return [];
  const dependantIds = visible.map(row => row.dependantId as Id);
  const designations = await readAboutPersons<Read>(ctx, {
    capability: input.capability,
    tables: peopleDependantDesignation,
    describe: input.personId ? { personId: input.personId } : { query: 'people.designations' },
    query: ({ reached, access }) => ctx.tx.select({ id: peoplePerson.id, ...DESIGNATION_COLUMNS, ...access })
      .from(peoplePerson)
      .innerJoin(peopleDependantDesignation, and(
        eq(peopleDependantDesignation.organizationId, peoplePerson.organizationId),
        eq(peopleDependantDesignation.personId, peoplePerson.id),
      ))
      .where(and(eq(peoplePerson.organizationId, ctx.organization.id), inArray(peopleDependantDesignation.dependantId, dependantIds), reached))
      .orderBy(asc(peopleDependantDesignation.validFrom), asc(peopleDependantDesignation.id)) as unknown as Promise<Read[]>,
  });
  const byDependant = new Map<Id, DesignationView[]>();
  for (const row of designations) {
    const view = designationView(row, input.on);
    byDependant.set(view.dependantId, [...(byDependant.get(view.dependantId) ?? []), view]);
  }
  return visible.map((row): DependantView => {
    const relation = row.relation as string;
    const birthDate = (row.birthDate ?? null) as LocalDate | null;
    const own = byDependant.get(row.dependantId as Id) ?? [];
    const scheme = (row.identifierScheme ?? null) as string | null;
    return {
      id: row.dependantId as Id,
      personId: row.id,
      name: row.name as string,
      birthDate,
      relation,
      relationLabelKey: rules.relations.find(item => item.code === relation)?.labelKey ?? 'huvela.people.identity_dependants.relations.other',
      identifier: scheme ? { scheme, country: row.identifierCountry as string, value: row.identifierValue as string } : null,
      linkedPersonId: (row.linkedPersonId ?? null) as Id | null,
      minor: isMinor(birthDate, input.on),
      state: row.state as ProposalState,
      proposedBySelf: row.proposedBy !== null && row.proposedBy !== undefined && row.proposedBy === row.id,
      approvalCaseId: (row.approvalCaseId ?? null) as Id | null,
      version: row.dependantVersion as number,
      designations: own,
      disposal: row.state === 'active'
        ? dependantDisposal({ recordedOn: dayOf(row.dependantCreatedAt), designations: spansOf(own) }, input.on)
        : { state: 'kept' },
    };
  });
}

async function viewOf(ctx: OperationContext, personId: Id, items: readonly DependantView[], on: LocalDate): Promise<DependantsView> {
  const rules = await dependantRules(ctx, on);
  const purposes = (await availablePurposes(ctx)).map((purpose): PurposeOption => ({
    key: purpose.key,
    labelKey: purpose.labelKey,
    relations: purpose.relations,
    fields: purpose.fields.map(field => ({ code: field.code, labelKey: field.labelKey, type: field.type, required: field.required, codes: field.codes ?? [] })),
    evidenceRequired: purpose.evidence.required,
  }));
  const relationships = (await relationshipsOf(ctx, { personId })).filter(item => item.recordState !== 'cancelled');
  const names = new Map<Id, string>();
  for (const legalEntityId of new Set(relationships.map(item => item.legalEntityId))) {
    const entity = await getLegalEntity(ctx, { id: legalEntityId });
    names.set(legalEntityId, entity.tradeName ?? entity.legalName);
  }
  const scopes = relationships.map((item): ScopeOption => ({
    relationshipId: item.id,
    legalEntityId: item.legalEntityId,
    legalEntityName: names.get(item.legalEntityId) ?? '',
    registrationNumber: item.registrationNumber,
    start: item.start,
    end: item.end,
  }));
  return { personId, on, items, relations: rules.relations, purposes, pack: rules.pack, scopes };
}

/**
 * The Dependants of a Person with their Designations, for the Person Record's Dependants tab.
 * Needs `personal_identity` about the Person; a reader without it gets an empty list.
 */
export const dependantsOf = defineQuery('people.dependants', async (ctx, input: { personId: Id; on?: LocalDate | null }): Promise<DependantsView> => {
  const on = input.on ? LocalDate.parse(input.on) : dependantsToday(ctx);
  // A Person outside the viewer's population is as if it did not exist: no scopes, no Legal Entities.
  if (!(await reachesPerson(ctx, 'huvela.people.view', input.personId))) throw notFound('person');
  const items = await readDependants(ctx, { capability: 'huvela.people.view', personId: input.personId, on });
  return viewOf(ctx, input.personId, items, on);
});

/** The viewer's own Dependants ("For me › My record"): only through the self rule. */
export const myDependants = defineQuery('people.myDependants', async (ctx, _input: Record<string, never>): Promise<DependantsView> => {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) throw new HuvelaError('no_access', { i18nKey: 'huvela.people.identity_dependants.errors.not_linked', details: { rule: 'access.not_linked' }, message: 'people: no linked Person' });
  const on = dependantsToday(ctx);
  const items = await readDependants(ctx, { capability: 'huvela.self.use', personId, on });
  return viewOf(ctx, personId, items, on);
});

/** One Dependant with its Designations, as the viewer may read it; else `not_found`. */
export async function dependantView(ctx: OperationContext, input: { personId: Id; dependantId: Id; self: boolean }): Promise<DependantView> {
  const on = dependantsToday(ctx);
  const items = await readDependants(ctx, { capability: input.self ? 'huvela.self.use' : 'huvela.people.view', personId: input.personId, on });
  const found = items.find(item => item.id === input.dependantId);
  if (!found) throw notFound('people_dependant');
  return found;
}

export interface DisposalCandidate {
  readonly personId: Id;
  readonly dependantId: Id;
  readonly name: string;
  readonly undesignatedSince: LocalDate;
  readonly proposedOn: LocalDate;
}

/**
 * Dependants proposed for disposal on a date: no Designation in force for 90 days, among the
 * Persons the viewer reaches with `personal_identity` (the privacy officer, HR).
 */
export const dependantsForDisposal = defineQuery('people.dependantsForDisposal', async (ctx, input: { on?: LocalDate | null }): Promise<readonly DisposalCandidate[]> => {
  const on = input.on ? LocalDate.parse(input.on) : dependantsToday(ctx);
  const items = await readDependants(ctx, { capability: 'huvela.people.view', personId: null, on });
  return items.flatMap(item => (item.disposal.state === 'proposed'
    ? [{ personId: item.personId, dependantId: item.id, name: item.name, undesignatedSince: item.disposal.undesignatedSince, proposedOn: item.disposal.proposedOn }]
    : []));
});
