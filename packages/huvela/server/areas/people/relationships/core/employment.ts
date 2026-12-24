/**
 * What the screens read about a Person's relationships, through the access module (ADR 0014 item
 * 7): the Employment tab of the Person Record and the people list's columns. The relationship is
 * the subject: a viewer whose population covers one of a Person's two relationships gets that one
 * and nothing about the other, not even that it exists. A viewer without `employment` gets the
 * work contact and no contract fact.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { getLegalEntity, listLegalEntities } from '../../../../kernel/structure';
import { type Instant, LocalDate } from '../../../../kernel/time';
import type { RecordState, RelationshipState } from './domain/status';
import { numberingFor } from '../external/domain/guardrails';
import { RELATIONSHIP_KINDS, type RelationshipKind, type RelationshipTraits } from './domain/traits';
import { readAboutRelationships } from './access';
import { notFound } from './errors';
import type { ContractTermsFact } from './fact-groups';
import { relationshipToday } from './kinds';
import { type MovementFinding, validateMovement } from './movements';
import { statuses, traitsMany } from './reads';
import { peopleMovement, peopleRelationship } from './schema';
import { categoriesOf, contractTypesOf, noShowUntil, relationshipPortFor } from './serving';
import { contractTermsTimeline } from './timelines';

interface RawRow {
  readonly id: Id;
  readonly [field: string]: unknown;
}

const COLUMNS = {
  id: peopleRelationship.id,
  personId: peopleRelationship.personId,
  legalEntityId: peopleRelationship.legalEntityId,
  kind: peopleRelationship.kind,
  recordState: peopleRelationship.recordState,
  registrationNumber: peopleRelationship.registrationNumber,
  startDate: peopleRelationship.startDate,
  endDate: peopleRelationship.endDate,
  cancelReason: peopleRelationship.cancelReason,
  workEmail: peopleRelationship.workEmail,
  workPhone: peopleRelationship.workPhone,
  version: peopleRelationship.version,
};

/** The relationships of some Persons the viewer may see, projected by the rule that reaches each. */
async function visibleRows(ctx: OperationContext, personIds: readonly Id[]): Promise<RawRow[]> {
  if (personIds.length === 0) return [];
  return readAboutRelationships<RawRow>(ctx, {
    capability: 'huvela.people.view',
    tables: peopleRelationship,
    describe: personIds.length === 1 ? { personId: personIds[0]! } : { list: 'relationships' },
    query: ({ where, select }) => ctx.tx.select({ ...COLUMNS, ...select }).from(peopleRelationship)
      .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.personId, [...personIds]), where))
      .orderBy(asc(peopleRelationship.startDate), asc(peopleRelationship.id)) as unknown as Promise<RawRow[]>,
  }) as Promise<RawRow[]>;
}

const hasEmployment = (row: RawRow) => row.kind !== undefined;

export interface ContractTermsEntry extends ContractTermsFact {
  readonly rowId: Id;
  readonly from: LocalDate;
  /** First day it no longer holds. */
  readonly to: LocalDate | null;
  readonly kind: 'change' | 'correction';
  readonly reason: string | null;
  readonly movementId: Id | null;
  readonly recordedAt: Instant;
}

export interface EmploymentRelationshipView {
  readonly id: Id;
  readonly legalEntity: { readonly id: Id; readonly name: string; readonly country: string };
  readonly workEmail: string | null;
  readonly workPhone: string | null;
  readonly version: number;
  /** Absent when the viewer does not read `employment` for this relationship. */
  readonly employment: {
    readonly kind: RelationshipKind;
    readonly recordState: RecordState;
    readonly state: RelationshipState;
    readonly stateFrom: LocalDate | null;
    readonly stateTo: LocalDate | null;
    readonly registrationNumber: string | null;
    readonly start: LocalDate;
    readonly end: LocalDate | null;
    readonly cancelReason: string | null;
    /**
     * For a confirmed relationship whose start has passed: the last day it may still be cancelled
     * as a no-show, while that day has not passed; `null` otherwise.
     */
    readonly noShowUntil: LocalDate | null;
    readonly category: { readonly code: string; readonly labelKey: string } | null;
    readonly traits: RelationshipTraits;
    /** The contract terms in force on the date, and every believed row by date. */
    readonly contractTerms: ContractTermsEntry | null;
    readonly contractHistory: readonly ContractTermsEntry[];
    /** For a draft: its hire Movement and what its confirmation would refuse or warn about. */
    readonly draft: { readonly movementId: Id; readonly findings: readonly MovementFinding[] } | null;
    /** The pack serving the Legal Entity, and whether it checks nothing statutory. */
    readonly pack: string;
    readonly recordsOnly: boolean;
  } | null;
}

export interface EmploymentView {
  readonly personId: Id;
  readonly on: LocalDate;
  readonly relationships: readonly EmploymentRelationshipView[];
  /** The kinds a new relationship may be drafted with now, the categories and contract types each offers per Legal Entity are asked separately. */
  readonly draftableKinds: readonly RelationshipKind[];
}

/**
 * The Employment tab of a Person Record on a date (default today): every relationship of the Person
 * the viewer may see, current and ended, with status, Legal Entity, Registration Number, dates,
 * category, traits and the contract terms with their history; for a draft, what blocks its
 * confirmation. Relationships outside the viewer's population are left out without a trace.
 */
/** The last day of the no-show window of a started confirmed relationship, while it is open. */
function noShowWindow(recordState: RecordState, start: LocalDate, country: string, today: LocalDate): LocalDate | null {
  if (recordState !== 'confirmed' || LocalDate.compare(start, today) > 0) return null;
  const until = noShowUntil(start, country);
  return until !== null && LocalDate.compare(today, until) <= 0 ? until : null;
}

export const employmentOf = defineQuery('people.employmentOf', async (ctx, input: { personId: Id; on?: LocalDate | null }): Promise<EmploymentView> => {
  const today = relationshipToday(ctx);
  const on = input.on ? LocalDate.parse(input.on) : today;
  const rows = await visibleRows(ctx, [input.personId]);
  const employed = rows.filter(hasEmployment);
  const ids = employed.map(row => row.id);
  const statusOf = await statuses(ctx, { relationshipIds: ids, date: on });
  const traitsOf = await traitsMany(ctx, { relationshipIds: ids, date: on });
  const entities = new Map<Id, Awaited<ReturnType<typeof getLegalEntity>>>();
  const relationships: EmploymentRelationshipView[] = [];
  for (const row of rows) {
    const legalEntityId = row.legalEntityId as Id;
    if (!entities.has(legalEntityId)) entities.set(legalEntityId, await getLegalEntity(ctx, { id: legalEntityId }));
    const entity = entities.get(legalEntityId)!;
    const base = { id: row.id, legalEntity: { id: entity.id, name: entity.displayName, country: entity.country }, workEmail: (row.workEmail ?? null) as string | null, workPhone: (row.workPhone ?? null) as string | null, version: row.version as number };
    if (!hasEmployment(row)) {
      relationships.push({ ...base, employment: null });
      continue;
    }
    const kind = row.kind as RelationshipKind;
    const recordState = row.recordState as RecordState;
    const start = row.startDate as LocalDate;
    const serving = relationshipPortFor(entity.country, on);
    const history = await contractTermsTimeline.history(ctx, { subjectId: row.id });
    const contractHistory: ContractTermsEntry[] = history.rows.map(entry => ({
      ...(entry.value as unknown as ContractTermsFact),
      rowId: entry.id,
      from: entry.from,
      to: entry.to,
      kind: entry.kind,
      reason: entry.reason,
      movementId: entry.origin?.movementId ?? null,
      recordedAt: entry.recordedAt,
    }));
    const contractTerms = contractHistory.find(entry => LocalDate.compare(entry.from, on) <= 0 && (entry.to === null || LocalDate.compare(on, entry.to) < 0)) ?? null;
    const status = statusOf.get(row.id)!;
    const traits = traitsOf.get(row.id)!;
    const offered = categoriesOf(serving.port, kind, on);
    const category = offered.find(item => item.code === traits.category);
    let draft: { movementId: Id; findings: readonly MovementFinding[] } | null = null;
    if (recordState === 'draft') {
      const [movement] = await ctx.tx.select().from(peopleMovement)
        .where(and(eq(peopleMovement.organizationId, ctx.organization.id), eq(peopleMovement.relationshipId, row.id), eq(peopleMovement.type, 'hire'), eq(peopleMovement.state, 'draft')))
        .limit(1);
      if (movement) {
        const validated = await validateMovement(ctx, {
          subject: { id: row.id, personId: input.personId, legalEntityId, country: entity.country, kind },
          type: 'hire',
          effectiveDate: start,
          proposed: movement.changes as Record<string, unknown>,
          reasonCode: movement.reasonCode,
        });
        draft = { movementId: movement.id, findings: validated.findings };
      }
    }
    relationships.push({
      ...base,
      employment: {
        kind,
        recordState,
        state: status.state,
        stateFrom: status.from,
        stateTo: status.to,
        registrationNumber: (row.registrationNumber ?? null) as string | null,
        start,
        end: (row.endDate ?? null) as LocalDate | null,
        cancelReason: (row.cancelReason ?? null) as string | null,
        noShowUntil: noShowWindow(recordState, start, entity.country, today),
        category: category ? { code: category.code, labelKey: category.labelKey } : null,
        traits: { onPayroll: traits.onPayroll, countsAsHeadcount: traits.countsAsHeadcount, tracksTime: traits.tracksTime, accruesLeave: traits.accruesLeave, mayManage: traits.mayManage, performance: traits.performance, disciplinary: traits.disciplinary },
        contractTerms,
        contractHistory,
        draft,
        pack: serving.pack,
        recordsOnly: serving.recordsOnly,
      },
    });
  }
  return { personId: input.personId, on, relationships, draftableKinds: RELATIONSHIP_KINDS };
});

export interface DraftOptions {
  readonly legalEntityId: Id;
  readonly pack: string;
  readonly recordsOnly: boolean;
  readonly kinds: readonly {
    readonly kind: RelationshipKind;
    readonly categories: readonly { readonly code: string; readonly labelKey: string; readonly default: boolean; readonly requiredFields: readonly string[] }[];
    readonly contractTypes: readonly { readonly type: string; readonly subtype: string | null; readonly labelKey: string }[];
    readonly numbered: boolean;
  }[];
}

/** What the draft form offers for a Legal Entity on a date (default: the Organization's first): categories and contract types per kind, from the serving pack. */
export const draftOptions = defineQuery('people.relationshipDraftOptions', async (ctx, input: { legalEntityId?: Id | null; on?: LocalDate | null }): Promise<DraftOptions> => {
  const on = input.on ? LocalDate.parse(input.on) : relationshipToday(ctx);
  const fallback = input.legalEntityId ? null : (await listLegalEntities(ctx, {}))[0];
  if (!input.legalEntityId && !fallback) throw notFound('legal_entity');
  const entity = fallback ?? await getLegalEntity(ctx, { id: input.legalEntityId! });
  const serving = relationshipPortFor(entity.country, on);
  const kinds = RELATIONSHIP_KINDS.map(kind => ({
    kind,
    categories: categoriesOf(serving.port, kind, on).map(category => ({ code: category.code, labelKey: category.labelKey, default: category.default, requiredFields: [...category.requiredFields] })),
    contractTypes: contractTypesOf(serving.port, kind).map(rule => ({ type: rule.type, subtype: rule.subtype, labelKey: rule.labelKey })),
    numbered: numberingFor(kind, serving.port.numbering[kind]) === 'series',
  }));
  return { legalEntityId: entity.id, pack: serving.pack, recordsOnly: serving.recordsOnly, kinds };
});

/** One relationship as a list cell shows it. */
export interface RelationshipCell {
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly legalEntity: string;
  readonly kind: RelationshipKind | null;
  readonly state: RelationshipState | null;
}

/** The visible relationships of the Persons of one list page, for its columns. */
export async function relationshipCells(ctx: OperationContext, personIds: readonly Id[]): Promise<Map<Id, RelationshipCell[]>> {
  const rows = await visibleRows(ctx, personIds);
  const on = relationshipToday(ctx);
  const statusOf = await statuses(ctx, { relationshipIds: rows.filter(hasEmployment).map(row => row.id), date: on });
  const names = new Map<Id, string>();
  const out = new Map<Id, RelationshipCell[]>();
  for (const row of rows) {
    const legalEntityId = row.legalEntityId as Id;
    if (!names.has(legalEntityId)) names.set(legalEntityId, (await getLegalEntity(ctx, { id: legalEntityId })).displayName);
    const personId = row.personId as Id;
    const cell: RelationshipCell = {
      relationshipId: row.id,
      legalEntityId,
      legalEntity: names.get(legalEntityId)!,
      kind: (row.kind ?? null) as RelationshipKind | null,
      state: statusOf.get(row.id)?.state ?? null,
    };
    out.set(personId, [...(out.get(personId) ?? []), cell]);
  }
  return out;
}
