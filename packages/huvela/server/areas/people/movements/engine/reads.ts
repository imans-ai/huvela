/**
 * The Movement screens' reads, through the access module with the relationship as the subject (a
 * Movement outside the viewer's population is neither returned nor counted):
 *
 * - `listMovements`: the specialist list (`huvela.movements.manage`), filtered by state, type,
 *   relationship or Person.
 * - `myMovementRequests`: the Movements the viewer started, for "My requests"
 *   (`huvela.movements.request`; a manager reads them about their current reports).
 * - `movementDetail`: one Movement for its page: before and after, findings while it is a draft,
 *   the pack review, its Documents and Acceptances, its Corrections and what the viewer may do.
 */
import { type SQL, and, desc, eq } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { caseState } from '../../../../kernel/approvals';
import { type DocumentView, type SubjectAcceptance, documentsOf } from '../../../../kernel/documents';
import { HuvelaError } from '../../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { getLegalEntity } from '../../../../kernel/structure';
import type { LocalDate } from '../../../../kernel/time';
import { everydayNames } from '../../identity/persons/names';
import { readAboutRelationships } from '../../relationships/core/access';
import type { MovementState, MovementType } from '../../relationships/core/domain/movement-types';
import { movementKind, relationshipToday } from '../../relationships/core/kinds';
import { type MovementFinding, actorOf, validateMovement } from '../../relationships/core/movements';
import type { MovementReview } from '../../relationships/core/ports';
import { peopleMovement, peopleRelationship } from '../../relationships/core/schema';
import { cancellationRefusal, correctionRefusal, isRetroactive, requestTypeOf } from './domain/lifecycle';
import { acceptancesOf, unaskedAcceptances } from './documents';
import { draftApprovers } from './engine';
import { movementNotFound } from './errors';
import { type MovementRow, findMovement, subjectOf } from './rows';
import { type MovementDetail, type MovementSummary, groupViews, summaryOf } from './views';

interface RawRow {
  id: Id;
  movementId: Id;
  personId: Id;
  legalEntityId: Id;
  type: MovementType;
  state: MovementState;
  reasonCode: string | null;
  effectiveDate: LocalDate;
  changes: Readonly<Record<string, unknown>>;
  basedOn: Readonly<Record<string, Id | null>>;
  review: MovementReview | null;
  pins: MovementRow['pins'];
  correctsMovementId: Id | null;
  approvalCaseId: Id | null;
  batchId: Id | null;
  originArea: string | null;
  originRef: string | null;
  appliedAt: MovementRow['appliedAt'];
  requestedBy: string;
  createdAt: MovementRow['createdAt'];
  version: number;
}

const COLUMNS = {
  movementId: peopleMovement.id,
  personId: peopleRelationship.personId,
  legalEntityId: peopleRelationship.legalEntityId,
  type: peopleMovement.type,
  state: peopleMovement.state,
  reasonCode: peopleMovement.reasonCode,
  effectiveDate: peopleMovement.effectiveDate,
  changes: peopleMovement.changes,
  basedOn: peopleMovement.basedOn,
  review: peopleMovement.review,
  pins: peopleMovement.pins,
  correctsMovementId: peopleMovement.correctsMovementId,
  approvalCaseId: peopleMovement.approvalCaseId,
  batchId: peopleMovement.batchId,
  originArea: peopleMovement.originArea,
  originRef: peopleMovement.originRef,
  appliedAt: peopleMovement.appliedAt,
  requestedBy: peopleMovement.requestedBy,
  createdAt: peopleMovement.createdAt,
  version: peopleMovement.version,
};

/** Movements joined to their relationship, inside the viewer's population for `capability`; rows without `employment` are dropped. */
async function readMovements(ctx: OperationContext, capability: PermissionCode, condition: SQL | undefined, describe: Readonly<Record<string, string>>): Promise<RawRow[]> {
  const rows = await readAboutRelationships<RawRow>(ctx, {
    capability,
    tables: [peopleRelationship, peopleMovement],
    describe,
    query: ({ where, select }) => ctx.tx.select({ id: peopleRelationship.id, ...COLUMNS, ...select }).from(peopleMovement)
      .innerJoin(peopleRelationship, and(eq(peopleRelationship.organizationId, peopleMovement.organizationId), eq(peopleRelationship.id, peopleMovement.relationshipId)))
      .where(and(eq(peopleMovement.organizationId, ctx.organization.id), condition, where))
      .orderBy(desc(peopleMovement.effectiveDate), desc(peopleMovement.createdAt)) as unknown as Promise<RawRow[]>,
  });
  return rows.filter(row => row.type !== undefined && row.state !== undefined) as RawRow[];
}

const rowOf = (raw: RawRow): MovementRow => ({
  id: raw.movementId,
  relationshipId: raw.id,
  type: raw.type,
  reasonCode: raw.reasonCode,
  effectiveDate: raw.effectiveDate,
  state: raw.state,
  changes: raw.changes,
  basedOn: raw.basedOn,
  review: raw.review,
  pins: raw.pins,
  approvalCaseId: raw.approvalCaseId,
  batchId: raw.batchId,
  originArea: raw.originArea,
  originRef: raw.originRef,
  correctsMovementId: raw.correctsMovementId,
  appliedAt: raw.appliedAt,
  requestedBy: raw.requestedBy,
  version: raw.version,
  createdAt: raw.createdAt,
} as MovementRow);

/** A Movement in a list: its summary, the Person's everyday name and the Legal Entity's name. */
export interface MovementListItem extends MovementSummary {
  readonly personName: string;
  readonly legalEntityName: string;
}

export interface MovementList {
  readonly items: readonly MovementListItem[];
  readonly total: number;
}

async function listItems(ctx: OperationContext, rows: readonly RawRow[]): Promise<MovementListItem[]> {
  const names = await everydayNames(ctx, rows.map(row => row.personId));
  const entities = new Map<Id, string>();
  for (const id of new Set(rows.map(row => row.legalEntityId))) entities.set(id, (await getLegalEntity(ctx, { id })).displayName);
  return rows.map(row => ({
    ...summaryOf(rowOf(row), row),
    personName: names.get(row.personId) ?? '',
    legalEntityName: entities.get(row.legalEntityId) ?? '',
  }));
}

export interface ListMovementsInput {
  readonly state?: MovementState | null;
  readonly type?: MovementType | null;
  readonly relationshipId?: Id | null;
  readonly personId?: Id | null;
  readonly limit?: number;
  readonly offset?: number;
}

/** The specialist list of Movements (`huvela.movements.manage`), newest effective date first. */
export const listMovements = defineQuery('people.listMovements', async (ctx, input: ListMovementsInput): Promise<MovementList> => {
  const condition = and(
    input.state ? eq(peopleMovement.state, input.state) : undefined,
    input.type ? eq(peopleMovement.type, input.type) : undefined,
    input.relationshipId ? eq(peopleMovement.relationshipId, input.relationshipId) : undefined,
    input.personId ? eq(peopleRelationship.personId, input.personId) : undefined,
  );
  const rows = await readMovements(ctx, 'huvela.movements.manage', condition, { list: 'movements', ...(input.state ? { state: input.state } : {}), ...(input.type ? { type: input.type } : {}) });
  const offset = Math.max(0, input.offset ?? 0);
  const limit = Math.min(Math.max(1, input.limit ?? 50), 200);
  return { items: await listItems(ctx, rows.slice(offset, offset + limit)), total: rows.length };
});

/** The Movements the viewer started (their Host User), for "My requests". */
export const myMovementRequests = defineQuery('people.myMovementRequests', async (ctx, _input: Record<string, never>): Promise<MovementList> => {
  const rows = await readMovements(ctx, 'huvela.movements.request', eq(peopleMovement.requestedBy, actorOf(ctx)), { list: 'my_movement_requests' });
  return { items: await listItems(ctx, rows), total: rows.length };
});

/** A pending Movement whose case is approved and that waits for an Acceptance nobody could ask: which. */
async function waitingWithNothingAsked(ctx: OperationContext, row: MovementRow): Promise<{ code: string; labelKey: string }[]> {
  if (row.state !== 'pending' || row.approvalCaseId === null) return [];
  if ((await caseState(ctx, { caseId: row.approvalCaseId }))?.state !== 'approved') return [];
  return unaskedAcceptances(ctx, row);
}

/** What the viewer may do with a Movement on its page. */
export interface MovementActions {
  readonly revise: boolean;
  readonly submit: boolean;
  readonly withdraw: boolean;
  readonly cancel: boolean;
  readonly correct: boolean;
}

export interface MovementPage extends MovementDetail {
  readonly personName: string;
  readonly legalEntityName: string;
  readonly documents: readonly DocumentView[];
  readonly acceptances: readonly SubjectAcceptance[];
  /** Correction Movements that point to this one, newest first. */
  readonly corrections: readonly MovementSummary[];
  /**
   * The blocking Acceptances an approved Movement waits for that could not be asked, for want of a
   * Document to accept: HR stores the document about the Movement and asks for the Acceptance on
   * it, or withdraws the Movement. Empty otherwise.
   */
  readonly unaskedAcceptances: readonly { readonly code: string; readonly labelKey: string }[];
  readonly actions: MovementActions;
}

/**
 * One Movement for its page: a specialist (`huvela.movements.manage`) reads any Movement their
 * Grants reach; anyone else (`huvela.movements.request`) only one they started, about a
 * relationship they still reach (to revise or withdraw it from "My requests").
 */
export const movementDetail = defineQuery('people.movementDetail', async (ctx, input: { movementId: Id }): Promise<MovementPage> => {
  const found = await findMovement(ctx, input.movementId);
  const specialist = ctx.can('huvela.movements.manage');
  const condition = specialist ? eq(peopleMovement.id, found.id) : and(eq(peopleMovement.id, found.id), eq(peopleMovement.requestedBy, actorOf(ctx)));
  const [raw] = (await readMovements(ctx, specialist ? 'huvela.movements.manage' : 'huvela.movements.request', condition, { movementId: found.id }));
  if (!raw) throw movementNotFound();
  const row = rowOf(raw);
  const { subject } = await subjectOf(ctx, row.relationshipId);
  let findings: readonly MovementFinding[] = [];
  let pack: string | null = null;
  let recordsOnly = false;
  if (row.state === 'draft' || row.state === 'stale') {
    const validated = await validateMovement(ctx, { subject, type: row.type, effectiveDate: row.effectiveDate, proposed: row.changes as Readonly<Record<string, unknown>>, reasonCode: row.reasonCode });
    findings = validated.findings;
    pack = validated.pack;
    recordsOnly = validated.recordsOnly;
  }
  const corrections = specialist
    ? (await readMovements(ctx, 'huvela.movements.manage', eq(peopleMovement.correctsMovementId, row.id), { correctsMovementId: row.id })).map(item => summaryOf(rowOf(item), item))
    : [];
  let documents: DocumentView[] = [];
  try {
    documents = await documentsOf(ctx, { subject: { kind: movementKind, id: row.id } });
  }
  catch (error) {
    // A reader without `huvela.documents.view` sees the Movement without its Documents.
    if (!(error instanceof HuvelaError) || (error.code !== 'no_permission' && error.code !== 'no_access')) throw error;
  }
  const today = relationshipToday(ctx);
  const [item] = await listItems(ctx, [raw]);
  return {
    ...summaryOf(row, subject),
    personName: item?.personName ?? '',
    legalEntityName: item?.legalEntityName ?? '',
    groupsView: await groupViews(ctx, { subject, effectiveDate: row.effectiveDate, changes: row.changes as Readonly<Record<string, unknown>> }),
    findings,
    review: row.review,
    retroactive: isRetroactive(row.effectiveDate, today),
    requestType: requestTypeOf(row.type, row.correctsMovementId !== null),
    approvers: await draftApprovers(ctx, row, subject),
    pack,
    recordsOnly,
    documents,
    acceptances: await acceptancesOf(ctx, row.id),
    corrections,
    unaskedAcceptances: await waitingWithNothingAsked(ctx, row),
    actions: {
      // A Movement of a batch is revised, submitted and withdrawn through its batch.
      revise: row.batchId === null && (row.state === 'draft' || row.state === 'stale'),
      submit: row.batchId === null && row.state === 'draft',
      withdraw: row.batchId === null && (row.state === 'draft' || row.state === 'stale' || row.state === 'pending'),
      cancel: specialist && cancellationRefusal(row, today) === null,
      correct: specialist && correctionRefusal(row, today) === null,
    },
  };
});
