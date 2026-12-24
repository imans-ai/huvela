/**
 * Pay-review Requests: any manager may ask compensation to review a report's pay, with a reason and
 * a justification and a desired date, never an amount (`fileReviewRequest`, under the people area's
 * `huvela.movements.request` about one of their reports). The request is planning data
 * (`compensation_planning`). A compensation holder turns it into an Off-cycle Pay Change draft, or
 * declines it with a note (`convertReviewRequest`): `requested → converted | declined`. Not an
 * Approval Case: a queue with a decision recorded.
 */
import { and, desc, eq, inArray } from 'drizzle-orm';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { proposeOffCycleChange } from '../structures';
import { MANAGE, REQUEST, actorOf, notFound, optionalText, payReviewRequestKind, refuse, requirePermission, requiredText } from './kinds';
import { type RequestState, compensationPayReviewRequest } from './schema';

/** The reasons a request may give: the pay reasons of the Movement reasons. */
export const REQUEST_REASONS = ['merit', 'adjustment', 'equity', 'retention', 'promotion'] as const;
export type RequestReason = (typeof REQUEST_REASONS)[number];

type RequestRow = typeof compensationPayReviewRequest.$inferSelect;

const subjectOf = (row: Pick<RequestRow, 'id' | 'personId' | 'legalEntityId' | 'relationshipId'>) => ({
  kind: payReviewRequestKind,
  id: row.id,
  personId: row.personId,
  legalEntityId: row.legalEntityId,
  employmentRelationshipId: row.relationshipId,
});

export interface FileRequestInput {
  readonly newId?: Id;
  readonly relationshipId: Id;
  readonly reasonCode: RequestReason;
  readonly justification: string;
  readonly desiredDate?: LocalDate | null;
}

export interface PayReviewRequestView {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly name: string;
  readonly reasonCode: string;
  readonly desiredDate: LocalDate | null;
  readonly state: RequestState;
  /** Absent when the viewer's rule does not carry `compensation_planning`. */
  readonly justification?: string;
  readonly decisionNote?: string | null;
  readonly offCycleChangeId: Id | null;
  readonly version: number;
}

/** A manager asks compensation to review a report's pay; no amount. */
export const fileReviewRequest = defineCommand('compensation.fileReviewRequest', async (ctx, input: FileRequestInput): Promise<{ readonly id: Id; readonly state: RequestState }> => {
  requirePermission(ctx, REQUEST);
  if (!(REQUEST_REASONS as readonly string[]).includes(input.reasonCode)) throw refuse('invalid_input', 'request_reason', ['reasonCode']);
  const justification = requiredText(input.justification, 'justification', 2000);
  const employment = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!employment) throw notFound('relationship');
  await authorize(ctx, { capability: REQUEST, subject: { personId: employment.personId, relationshipId: employment.relationshipId, legalEntityId: employment.legalEntityId }, classes: ['employment'] });
  const [row] = await ctx.tx.insert(compensationPayReviewRequest).values({
    ...(input.newId ? { id: input.newId } : {}),
    organizationId: ctx.organization.id,
    relationshipId: employment.relationshipId,
    personId: employment.personId,
    legalEntityId: employment.legalEntityId,
    requestedBy: actorOf(ctx),
    reasonCode: input.reasonCode,
    justification,
    desiredDate: input.desiredDate ? LocalDate.parse(input.desiredDate) : null,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'compensation.pay_review_request.filed',
    subject: subjectOf(row!),
    changes: [{ table: compensationPayReviewRequest, id: row!.id, fields: [compensationPayReviewRequest.reasonCode, compensationPayReviewRequest.justification] }],
  });
  return { id: row!.id, state: row!.state };
});

export type ConvertRequestInput
  = | {
    readonly requestId: Id;
    readonly decision: 'convert';
    readonly effectiveDate: LocalDate;
    /** The new base pay, absolute, in the `pay` area's shape. */
    readonly basePay: Readonly<Record<string, unknown>>;
    readonly justification: string;
  }
  | { readonly requestId: Id; readonly decision: 'decline'; readonly note: string };

/** Turns a request into an Off-cycle Pay Change draft, or declines it with a note. Send its version. */
export const convertReviewRequest = defineCommand('compensation.convertReviewRequest', async (ctx, input: ConvertRequestInput): Promise<{ readonly id: Id; readonly state: RequestState; readonly offCycleChangeId: Id | null }> => {
  requirePermission(ctx, MANAGE);
  const [row] = await ctx.tx.select().from(compensationPayReviewRequest)
    .where(and(eq(compensationPayReviewRequest.organizationId, ctx.organization.id), eq(compensationPayReviewRequest.id, input.requestId)))
    .for('update');
  if (!row) throw notFound('compensation_pay_review_request');
  ctx.expectVersion(row.version);
  if (row.state !== 'requested') throw refuse('domain_rule_violated', 'request_decided', ['requestId'], { state: row.state });
  await authorize(ctx, { capability: MANAGE, subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, classes: ['compensation', 'compensation_planning'] });
  let offCycleChangeId: Id | null = null;
  let note: string | null;
  if (input.decision === 'convert') {
    const change = await proposeOffCycleChange(ctx, {
      relationshipId: row.relationshipId,
      effectiveDate: input.effectiveDate,
      reasonCode: null,
      basePay: input.basePay,
      justification: input.justification,
    });
    offCycleChangeId = change.id;
    note = optionalText(input.justification);
  }
  else {
    note = requiredText(input.note, 'note', 2000);
  }
  const state: RequestState = input.decision === 'convert' ? 'converted' : 'declined';
  const [updated] = await ctx.tx.update(compensationPayReviewRequest)
    .set({ state, decisionNote: note, offCycleChangeId, decidedBy: actorOf(ctx), decidedAt: ctx.clock.now(), version: row.version + 1 })
    .where(and(eq(compensationPayReviewRequest.organizationId, ctx.organization.id), eq(compensationPayReviewRequest.id, row.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: `compensation.pay_review_request.${state}`,
    subject: subjectOf(row),
    changes: [{ table: compensationPayReviewRequest, id: row.id, fields: [{ column: compensationPayReviewRequest.state, from: 'requested', to: state }, compensationPayReviewRequest.decisionNote] }],
  });
  return { id: updated!.id, state: updated!.state, offCycleChangeId };
});

/** The Pay-review Requests the viewer reaches, newest first; by state when asked. */
export const reviewRequests = defineQuery('compensation.reviewRequests', async (ctx, input: { states?: readonly RequestState[] | null }): Promise<PayReviewRequestView[]> => {
  requirePermission(ctx, MANAGE);
  const table = compensationPayReviewRequest;
  const states = input.states && input.states.length > 0 ? input.states : null;
  const rows = await readWithAccess(ctx, {
    capability: MANAGE,
    subjectKind: payReviewRequestKind,
    subject: { person: table.personId, relationship: table.relationshipId, legalEntity: table.legalEntityId },
    tables: [table],
    ...(states ? { describe: { states: [...states] } } : {}),
    query: ({ where, select }) => ctx.tx.select({
      id: table.id,
      relationshipId: table.relationshipId,
      personId: table.personId,
      legalEntityId: table.legalEntityId,
      reasonCode: table.reasonCode,
      desiredDate: table.desiredDate,
      state: table.state,
      justification: table.justification,
      decisionNote: table.decisionNote,
      offCycleChangeId: table.offCycleChangeId,
      version: table.version,
      ...select,
    }).from(table)
      .where(and(eq(table.organizationId, ctx.organization.id), states ? inArray(table.state, [...states]) : undefined, where))
      .orderBy(desc(table.createdAt)),
  });
  return withNames(ctx, rows.flatMap((row) => {
    const { personId, relationshipId, legalEntityId, reasonCode, desiredDate, state, offCycleChangeId, version } = row;
    if (personId === undefined || relationshipId === undefined || legalEntityId === undefined || reasonCode === undefined
      || desiredDate === undefined || state === undefined || offCycleChangeId === undefined || version === undefined) return [];
    return [{ ...row, personId, relationshipId, legalEntityId, reasonCode, desiredDate, state, offCycleChangeId, version }];
  }));
});

async function withNames<R extends { personId: Id }>(ctx: OperationContext, rows: readonly R[]): Promise<(R & { name: string })[]> {
  const ids = [...new Set(rows.map(row => row.personId))];
  const names = ids.length > 0 ? await people(ctx).displayNames(ctx, { personIds: ids, purpose: 'everyday' }) : new Map<Id, string>();
  return rows.map(row => ({ ...row, name: names.get(row.personId) ?? '' }));
}
