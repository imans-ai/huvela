/**
 * Document Requests: asking a Person for a Document of a type by a due date the calendar computes,
 * telling them, and fulfilling the request by storing the Document.
 *
 * - `requestDocument` (under `huvela.documents.manage`): the due date comes from a calendar rule and
 *   anchor over the relationship's calendar (the Legal Entity's without one); the rule, anchor and
 *   dataset versions are kept with it. The Person gets a mandatory Notification.
 * - `fulfilRequest`: the Person it was asked of uploads, which leaves a draft for review (the
 *   request is `submitted` until an HR user issues or rejects it); an HR user storing it issues it
 *   at once. Either may upload write-only. The Person's own upload into an occupational-health
 *   Document waits for a clinical review before it can be issued (`clinical.ts`). A rejected upload
 *   opens the request again and the next upload is a new version of the same Document.
 * - `cancelRequest`; `requestsOf` (HR); `myDocuments` (the person's own Documents and requests);
 *   `requestStatus`, what a Task waiting on a request reads.
 */
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { type DataClass, linkedPersonOf, population } from '../access';
import { recordAuditEvent } from '../audit';
import { type DeadlineRule, calendarOfLegalEntity, calendarOfRelationship, deadline } from '../calendar';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, newId } from '../ids';
import { emit } from '../notifications';
import type { LocalDate } from '../time';
import { type RequestState, afterSubmission, cancellable, overdue } from './domain/lifecycle';
import {
  type Anchors, type DocumentView, type SentDocument, actorId, addVersion, authorizeManage, checkType, createDocument, lockDocument, notFound,
  ownDocuments, readingDate, refuse, resolveAnchors, sentDocuments,
} from './documents';
import { VIEW, documentRequestKind, documentRequestedType } from './kinds';
import { documentRequest } from './schema';
import type { DocumentFile } from './storage';

type RequestRow = typeof documentRequest.$inferSelect;

export interface RequestView {
  readonly id: Id;
  readonly type: string;
  readonly dataClass: DataClass;
  readonly personId: Id;
  readonly relationshipId: Id | null;
  readonly legalEntityId: Id;
  readonly dueOn: LocalDate;
  readonly state: RequestState;
  /** Open and past its due date, on the date of the reading. */
  readonly overdue: boolean;
  readonly documentId: Id | null;
  readonly versionId: Id | null;
  readonly taskId: Id | null;
  readonly createdAt: string;
  readonly version: number;
}

function requestView(ctx: OperationContext, row: RequestRow): RequestView {
  return {
    id: row.id,
    type: row.typeCode,
    dataClass: row.dataClass,
    personId: row.personId,
    relationshipId: row.employmentRelationshipId,
    legalEntityId: row.legalEntityId,
    dueOn: row.dueOn,
    state: row.state,
    overdue: overdue(row, readingDate(ctx)),
    documentId: row.documentId,
    versionId: row.versionId,
    taskId: row.taskId,
    createdAt: row.createdAt,
    version: row.version,
  };
}

const auditSubject = (row: RequestRow) => ({
  kind: documentRequestKind,
  id: row.id,
  legalEntityId: row.legalEntityId,
  personId: row.personId,
  ...(row.employmentRelationshipId ? { employmentRelationshipId: row.employmentRelationshipId } : {}),
});

const anchorsOf = (row: RequestRow): Anchors => ({ personId: row.personId, relationshipId: row.employmentRelationshipId, legalEntityId: row.legalEntityId });

async function lockRequest(ctx: CommandContext, id: Id): Promise<RequestRow> {
  const [row] = await ctx.tx.select().from(documentRequest)
    .where(and(eq(documentRequest.organizationId, ctx.organization.id), eq(documentRequest.id, id)))
    .for('update');
  if (!row) throw notFound('document_request');
  return row;
}

async function bumpRequest(ctx: CommandContext, row: RequestRow, set: Partial<typeof documentRequest.$inferInsert>): Promise<RequestRow> {
  const [updated] = await ctx.tx.update(documentRequest)
    .set({ ...set, version: sql`${documentRequest.version} + 1` })
    .where(eq(documentRequest.id, row.id))
    .returning();
  return updated!;
}

// ---------------------------------------------------------------------------------------------
// Commands

export interface RequestDocumentInput {
  /** A code of the document-type Catalog. */
  readonly type: string;
  readonly personId?: Id | null;
  /** The relationship whose calendar computes the due date; without one, the Legal Entity's. */
  readonly relationshipId?: Id | null;
  readonly legalEntityId?: Id | null;
  /** The Data Class of the Document asked for. */
  readonly dataClass: DataClass;
  /** How the due date is computed from the anchor (`relative`, `day_of_month`...). */
  readonly due: DeadlineRule;
  /** Default: today. */
  readonly anchor?: LocalDate | null;
  /** The Task this request will be the evidence of. */
  readonly taskId?: Id | null;
  /** For deterministic demo data; otherwise a new id is made. */
  readonly id?: Id;
}

/**
 * Asks a Person for a Document of a type by a due date computed by the calendar, and tells them.
 * A calendar not covered by the pack on the way to the date is a typed `stale_dataset`.
 */
export const requestDocument = defineCommand('documents.request', async (ctx, input: RequestDocumentInput): Promise<RequestView> => {
  const anchors = await resolveAnchors(ctx, input);
  if (anchors.personId === null) throw refuse('invalid_input', 'person_required', ['personId']);
  await checkType(ctx, { type: input.type, legalEntityId: anchors.legalEntityId });
  await authorizeManage(ctx, anchors, input.dataClass);
  const row = await openRequest(ctx, { ...input, anchors: { ...anchors, personId: anchors.personId } });
  await auditRequestCreated(ctx, row);
  return requestView(ctx, row);
});

/** The audit event of a new request (`requestDocument`, `openRequestFor`; the demo seed, through `openRequest`). */
export async function auditRequestCreated(ctx: CommandContext, row: RequestRow): Promise<void> {
  await recordAuditEvent(ctx, {
    action: 'documents.request.created',
    subject: auditSubject(row),
    changes: [{ table: documentRequest, id: row.id, fields: [{ column: documentRequest.typeCode, to: row.typeCode }, { column: documentRequest.dueOn, to: row.dueOn }] }],
  });
}

/**
 * Computes the due date, records the request and tells the Person; the caller has authorised it and
 * records the audit event.
 */
export async function openRequest(
  ctx: CommandContext,
  input: Pick<RequestDocumentInput, 'type' | 'dataClass' | 'due' | 'anchor' | 'taskId' | 'id'> & { anchors: Anchors & { personId: Id } },
): Promise<RequestRow> {
  const { anchors } = input;
  const anchor = input.anchor ?? readingDate(ctx);
  // A relationship not in force on the anchor (a future start asked for documents before its
  // first day) has no place of work yet: its Legal Entity's calendar counts the days.
  const calendar = anchors.relationshipId
    ? await calendarOfRelationship(ctx, { relationshipId: anchors.relationshipId, date: anchor }).catch(async (error: unknown) => {
        const rule = HuvelaError.is(error, 'domain_rule_violated') ? (error.details as { readonly rule?: unknown } | undefined)?.rule : null;
        if (rule === 'not_in_force') return calendarOfLegalEntity(ctx, { legalEntityId: anchors.legalEntityId });
        throw error;
      })
    : await calendarOfLegalEntity(ctx, { legalEntityId: anchors.legalEntityId });
  const due = await deadline(ctx, { calendar, rule: input.due, anchor });
  if (due.status !== 'found') {
    throw new HuvelaError('stale_dataset', {
      i18nKey: 'huvela.documents.errors.due_not_covered',
      params: { coverageUntil: due.coverageUntil },
      message: 'documents: the calendar does not cover the due date',
      details: { rule: 'documents.due_not_covered', fields: ['due'] },
    });
  }
  const [row] = await ctx.tx.insert(documentRequest).values({
    id: input.id ?? newId(),
    organizationId: ctx.organization.id,
    typeCode: input.type,
    personId: anchors.personId,
    employmentRelationshipId: anchors.relationshipId,
    legalEntityId: anchors.legalEntityId,
    dataClass: input.dataClass,
    dueOn: due.date,
    dueRule: input.due,
    dueAnchor: anchor,
    dueVersions: due.versions,
    state: 'open',
    taskId: input.taskId ?? null,
    requestedBy: actorId(ctx),
  }).returning();
  await emit(ctx, {
    type: documentRequestedType,
    recipients: [{ personId: anchors.personId }],
    subject: { kind: documentRequestKind, id: row!.id, personId: anchors.personId, relationshipId: anchors.relationshipId, legalEntityId: anchors.legalEntityId },
    params: { dueOn: due.date },
    key: `documents.requested:${row!.id}`,
  });
  return row!;
}

export interface FulfilRequestInput {
  readonly requestId: Id;
  readonly file: DocumentFile;
  readonly title?: string | null;
  readonly expiresOn?: LocalDate | null;
  /** Default `false`. `true`: the uploader is told the file was sent and is never served it. */
  readonly writeOnly?: boolean;
}

/**
 * Fulfils a request by storing its Document (send the request's version last read). The Person it
 * was asked of leaves a draft for review; anyone else needs `huvela.documents.manage` for its class
 * and issues it at once.
 */
export const fulfilRequest = defineCommand('documents.fulfilRequest', async (ctx, input: FulfilRequestInput): Promise<RequestView> => {
  const row = await lockRequest(ctx, input.requestId);
  const own = (await linkedPersonOf(ctx)) === row.personId;
  if (!own) await authorizeManage(ctx, anchorsOf(row), row.dataClass);
  ctx.expectVersion(row.version);
  return fulfil(ctx, row, input, own);
});

/** Stores the file for a locked request: a draft for review when the person uploads it, issued otherwise; records the audit event. */
async function fulfil(ctx: CommandContext, row: RequestRow, input: Omit<FulfilRequestInput, 'requestId'>, own: boolean): Promise<RequestView> {
  const next = afterSubmission(row, { issued: !own });
  if (typeof next !== 'string') throw refuse('domain_rule_violated', next.refused, ['requestId']);
  const expiresOn = input.expiresOn === undefined ? {} : { expiresOn: input.expiresOn };
  const upload = { file: input.file, issue: !own, writeOnly: input.writeOnly ?? false, byOwner: own };
  const stored = row.documentId
    ? await addVersion(ctx, await lockDocument(ctx, row.documentId), { ...upload, reason: null, ...expiresOn })
    : await createDocument(ctx, { ...upload, type: row.typeCode, anchors: anchorsOf(row), dataClass: row.dataClass, title: input.title ?? null, ...expiresOn });
  const updated = await bumpRequest(ctx, row, {
    state: next,
    documentId: stored.document.id,
    versionId: stored.version.id,
    closedAt: next === 'fulfilled' ? ctx.clock.now() : null,
  });
  await recordAuditEvent(ctx, {
    action: next === 'fulfilled' ? 'documents.request.fulfilled' : 'documents.request.submitted',
    subject: auditSubject(row),
    changes: [{ table: documentRequest, id: row.id, fields: [{ column: documentRequest.state, from: row.state, to: next }, documentRequest.versionId] }],
  });
  return requestView(ctx, updated);
}

/**
 * Opens a request for a module that authorized it in its own command or runs it as due work (the
 * people area's document requirements): the same due date, Notification and audit event as
 * `requestDocument`, without the caller's `huvela.documents.manage`.
 */
export async function openRequestFor(ctx: CommandContext, input: RequestDocumentInput): Promise<RequestView> {
  const anchors = await resolveAnchors(ctx, input);
  if (anchors.personId === null) throw refuse('invalid_input', 'person_required', ['personId']);
  await checkType(ctx, { type: input.type, legalEntityId: anchors.legalEntityId });
  const row = await openRequest(ctx, { ...input, anchors: { ...anchors, personId: anchors.personId } });
  await auditRequestCreated(ctx, row);
  return requestView(ctx, row);
}

/**
 * Submits a file for a request as the person it was asked of would, leaving a draft for review:
 * for the demo loader and for a module that already established who uploads.
 */
export async function submitForReview(ctx: CommandContext, input: FulfilRequestInput): Promise<RequestView> {
  const row = await lockRequest(ctx, input.requestId);
  return fulfil(ctx, row, input, true);
}

/** The requests asked of some Persons as plain facts, without the access projection: for a module that decided access for its own subject. */
export async function requestFacts(ctx: OperationContext, input: { personIds: readonly Id[] }): Promise<RequestView[]> {
  if (input.personIds.length === 0) return [];
  const rows = await ctx.tx.select().from(documentRequest)
    .where(and(eq(documentRequest.organizationId, ctx.organization.id), inArray(documentRequest.personId, [...new Set(input.personIds)])))
    .orderBy(desc(documentRequest.createdAt));
  return rows.map(row => requestView(ctx, row));
}

/** Cancels an open or submitted request (send its version last read), with an optional reason. */
export const cancelRequest = defineCommand('documents.cancelRequest', async (ctx, input: { requestId: Id; reason?: string | null }): Promise<RequestView> => {
  const row = await lockRequest(ctx, input.requestId);
  await authorizeManage(ctx, anchorsOf(row), row.dataClass);
  ctx.expectVersion(row.version);
  if (!cancellable(row)) throw refuse('domain_rule_violated', 'request_closed', ['requestId']);
  const updated = await bumpRequest(ctx, row, { state: 'cancelled', closedAt: ctx.clock.now() });
  const reason = input.reason?.trim();
  await recordAuditEvent(ctx, {
    action: 'documents.request.cancelled',
    subject: auditSubject(row),
    ...(reason ? { reason } : {}),
    changes: [{ table: documentRequest, id: row.id, fields: [{ column: documentRequest.state, from: row.state, to: 'cancelled' }] }],
  });
  return requestView(ctx, updated);
});

// ---------------------------------------------------------------------------------------------
// Queries

/** The requests of a Person the reader may see under `huvela.documents.view`, newest first. */
export const requestsOf = defineQuery('documents.requestsOf', async (ctx, input: { personId: Id }): Promise<RequestView[]> => {
  const inPopulation = await population(ctx, {
    capability: VIEW,
    subject: { person: documentRequest.personId, relationship: documentRequest.employmentRelationshipId, legalEntity: documentRequest.legalEntityId },
  });
  const rows = await ctx.tx.select().from(documentRequest)
    .where(and(eq(documentRequest.organizationId, ctx.organization.id), eq(documentRequest.personId, input.personId), inPopulation))
    .orderBy(desc(documentRequest.createdAt));
  return rows.map(row => requestView(ctx, row));
});

export interface MyDocuments {
  /** Whether the viewer is linked to a Person; when not, both lists are empty. */
  readonly linked: boolean;
  /** Requests still waiting for the person (open or awaiting review), soonest due first. */
  readonly requests: readonly RequestView[];
  readonly documents: readonly DocumentView[];
  /** The files the viewer uploaded write-only: that each was sent and where it stands, never its content. */
  readonly sent: readonly SentDocument[];
}

/** The viewer's own Documents and the requests waiting for them (the self rule only). */
export const myDocuments = defineQuery('documents.mine', async (ctx, _input: Record<string, never>): Promise<MyDocuments> => {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return { linked: false, requests: [], documents: [], sent: await sentDocuments(ctx) };
  const requests = await ctx.tx.select().from(documentRequest)
    .where(and(eq(documentRequest.organizationId, ctx.organization.id), eq(documentRequest.personId, personId), inArray(documentRequest.state, ['open', 'submitted'])))
    .orderBy(documentRequest.dueOn);
  return {
    linked: true,
    requests: requests.map(row => requestView(ctx, row)),
    documents: await ownDocuments(ctx, personId),
    sent: await sentDocuments(ctx),
  };
});

/** What a Task waiting on a request reads: its state and the Document and version stored for it. */
export const requestStatus = defineQuery('documents.requestStatus', async (ctx, input: { requestId: Id }): Promise<Pick<RequestView, 'id' | 'state' | 'documentId' | 'versionId' | 'dueOn' | 'overdue'>> => {
  const [row] = await ctx.tx.select().from(documentRequest)
    .where(and(eq(documentRequest.organizationId, ctx.organization.id), eq(documentRequest.id, input.requestId)));
  if (!row) throw notFound('document_request');
  const view = requestView(ctx, row);
  return { id: view.id, state: view.state, documentId: view.documentId, versionId: view.versionId, dueOn: view.dueOn, overdue: view.overdue };
});

/** For the privacy module's export: every request asked of a Person. */
export async function requestsAbout(ctx: OperationContext, personId: Id): Promise<RequestView[]> {
  const rows = await ctx.tx.select().from(documentRequest)
    .where(and(eq(documentRequest.organizationId, ctx.organization.id), eq(documentRequest.personId, personId)))
    .orderBy(desc(documentRequest.createdAt));
  return rows.map(row => requestView(ctx, row));
}
