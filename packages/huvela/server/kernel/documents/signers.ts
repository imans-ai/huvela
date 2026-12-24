/**
 * Required Signers of a Document Version: who must sign one version, and where
 * each of them stands.
 *
 * - `requireSigners(ctx, { versionId, signers })`, under `huvela.documents.manage` for the
 *   Document's class: each signer has a role (a snake_case code the requiring module names) and is
 *   a Person (`personId` or `relationshipId`), asked to sign through an Acceptance Request of the
 *   version (default level: a simple electronic signature; the pack may raise it), or an external
 *   party (`external: { name }`) who signs only on paper. Only the issued version in force takes
 *   signers; a Person appears once per version. Signers are added, never removed.
 * - `signerStates(ctx, { versionId })`: each signer `pending`, `signed`, `refused`, `unable`,
 *   `superseded` or `withdrawn`, by which means (`in_app`, `provider`, `on_behalf`), and whether the
 *   version's signatures are complete. Read under the Document's own access rules.
 * - `recordSignature(ctx, { signerId, means: 'on_behalf', outcome?, signedDocument, … })`, under
 *   `huvela.documents.manage`: a hand-signed copy, scanned, recorded on the signer's behalf with the
 *   recorder named. A Person signer's request is answered as `recordAcceptanceOnBehalf` would; an
 *   external signer gets the same paper record. A Person signs in the app through their own
 *   Acceptance Request, in their Inbox, and a provider's signature comes back through the provider
 *   port when one exists.
 * - `requireSignersFor` and `signerFacts`: the same without the caller's documents Permission and
 *   access projection, for a module that decided access for its own record (learning's certificate).
 *
 * Hidden: the immutable signer rows, the Acceptance Requests and their Notifications, the state read
 * from the request, the Acceptance and the paper record, the order of the signers.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, newId } from '../ids';
import { openAcceptanceRequest, refuse } from './acceptance';
import { actorId, authorizeManage, getDocument, lockDocument, notFound, resolveAnchors } from './documents';
import type { AcceptanceLevel } from './domain/acceptance';
import { type SignatureMeans, type SignerState, isSignerRole, signaturesComplete, signerState } from './domain/signers';
import { documentSignerKind } from './kinds';
import { type OnBehalfRecord, type OnBehalfView, onBehalfRecords, onBehalfView, writeOnBehalf } from './on-behalf';
import { acceptance, acceptanceRequest, document, documentSigner, documentVersion } from './schema';

type DocumentRow = typeof document.$inferSelect;
type SignerRow = typeof documentSigner.$inferSelect;

/** One signer a version requires: a Person, or an external party named on the paper. */
export type SignerInput
  = | { readonly role: string; readonly personId?: Id | null; readonly relationshipId?: Id | null; readonly level?: AcceptanceLevel | null }
    | { readonly role: string; readonly external: { readonly name: string } };

export interface RequireSignersInput {
  /** The issued version in force that must be signed. */
  readonly versionId: Id;
  readonly signers: readonly SignerInput[];
}

/** One signer and where they stand. */
export interface SignerView {
  readonly id: Id;
  readonly position: number;
  readonly role: string;
  readonly personId: Id | null;
  readonly relationshipId: Id | null;
  /** The external party's name; `null` for a Person signer. */
  readonly externalName: string | null;
  /** The Acceptance Request a Person signer answers. */
  readonly requestId: Id | null;
  readonly state: SignerState;
  readonly means: SignatureMeans | null;
  /** When it was signed or declined. */
  readonly answeredAt: string | null;
  /** The paper record, when someone recorded it on the signer's behalf. */
  readonly onBehalf: OnBehalfView | null;
}

export interface SignerStates {
  readonly documentId: Id;
  readonly versionId: Id;
  /** Every signer signed (and there is at least one). */
  readonly complete: boolean;
  readonly signers: readonly SignerView[];
}

const MAX_SIGNERS = 20;

// ---------------------------------------------------------------------------------------------
// Reading

/** The signers of some versions with their states, as plain facts (no access projection). */
async function statesOf(ctx: OperationContext, versionIds: readonly Id[]): Promise<Map<Id, SignerView[]>> {
  const ids = [...new Set(versionIds)];
  const result = new Map<Id, SignerView[]>(ids.map(id => [id, []]));
  if (ids.length === 0) return result;
  const organizationId = ctx.organization.id;
  const signers = await ctx.tx.select().from(documentSigner)
    .where(and(eq(documentSigner.organizationId, organizationId), inArray(documentSigner.versionId, ids)))
    .orderBy(asc(documentSigner.position));
  if (signers.length === 0) return result;
  const documentIds = [...new Set(signers.map(signer => signer.documentId))];
  const owners = await ctx.tx.select({ id: document.id, currentVersionId: document.currentVersionId }).from(document)
    .where(and(eq(document.organizationId, organizationId), inArray(document.id, documentIds)));
  const requestIds = signers.flatMap(signer => (signer.requestId ? [signer.requestId] : []));
  const requests = requestIds.length === 0
    ? []
    : await ctx.tx.select({ id: acceptanceRequest.id, state: acceptanceRequest.state }).from(acceptanceRequest)
        .where(and(eq(acceptanceRequest.organizationId, organizationId), inArray(acceptanceRequest.id, requestIds)));
  const accepted = requestIds.length === 0
    ? []
    : await ctx.tx.select({ requestId: acceptance.requestId, method: acceptance.authenticationMethod, acceptedAt: acceptance.acceptedAt }).from(acceptance)
        .where(and(eq(acceptance.organizationId, organizationId), inArray(acceptance.requestId, requestIds)));
  const paper = await onBehalfRecords(ctx, { requestIds, signerIds: signers.map(signer => signer.id) });
  for (const signer of signers) {
    const request = requests.find(item => item.id === signer.requestId) ?? null;
    const given = accepted.find(item => item.requestId === signer.requestId) ?? null;
    const record = paper.find(item => (signer.requestId !== null && item.requestId === signer.requestId) || item.signerId === signer.id) ?? null;
    const owner = owners.find(item => item.id === signer.documentId);
    const { state, means } = signerState({
      requestState: request?.state ?? null,
      acceptedBy: given?.method ?? null,
      onBehalf: record?.outcome ?? null,
      versionInForce: owner?.currentVersionId === signer.versionId,
    });
    result.get(signer.versionId)!.push({
      id: signer.id,
      position: signer.position,
      role: signer.role,
      personId: signer.personId,
      relationshipId: signer.employmentRelationshipId,
      externalName: signer.externalName,
      requestId: signer.requestId,
      state,
      means,
      answeredAt: given?.acceptedAt ?? record?.recordedAt ?? null,
      onBehalf: record ? onBehalfView(record) : null,
    });
  }
  return result;
}

const statesView = (documentId: Id, versionId: Id, signers: readonly SignerView[]): SignerStates => ({
  documentId,
  versionId,
  complete: signaturesComplete(signers.map(signer => signer.state)),
  signers,
});

/**
 * The Required Signers of versions and where each stands, as plain facts without the access
 * projection: for a module that decided access for its own record (learning's certificate).
 */
export async function signerFacts(ctx: OperationContext, input: { versionIds: readonly Id[] }): Promise<SignerStates[]> {
  const ids = [...new Set(input.versionIds)];
  if (ids.length === 0) return [];
  const versions = await ctx.tx.select({ id: documentVersion.id, documentId: documentVersion.documentId }).from(documentVersion)
    .where(and(eq(documentVersion.organizationId, ctx.organization.id), inArray(documentVersion.id, ids)));
  const states = await statesOf(ctx, versions.map(version => version.id));
  return versions.map(version => statesView(version.documentId, version.id, states.get(version.id) ?? []));
}

/**
 * The Required Signers of one version and where each stands, for a reader of its Document (the
 * Document's own access rules decide, including a subject authorizer).
 */
export const signerStates = defineQuery('documents.signerStates', async (ctx, input: { versionId: Id }): Promise<SignerStates> => {
  const readable = await getDocument(ctx, { id: await documentIdOfVersion(ctx, input.versionId) });
  const states = await statesOf(ctx, [input.versionId]);
  return statesView(readable.id, input.versionId, states.get(input.versionId) ?? []);
});

// ---------------------------------------------------------------------------------------------
// Requiring signers

async function documentIdOfVersion(ctx: OperationContext, versionId: Id): Promise<Id> {
  const [row] = await ctx.tx.select({ documentId: documentVersion.documentId }).from(documentVersion)
    .where(and(eq(documentVersion.organizationId, ctx.organization.id), eq(documentVersion.id, versionId)));
  if (!row) throw notFound('document_version');
  return row.documentId;
}

/** Adds signers to the issued version in force; the caller authorized it. Records the audit event. */
async function addSigners(ctx: CommandContext, row: DocumentRow, input: RequireSignersInput): Promise<SignerStates> {
  if (row.currentVersionId !== input.versionId) throw refuse('domain_rule_violated', 'version_not_in_force', ['versionId']);
  if (input.signers.length === 0) throw refuse('invalid_input', 'signers_required', ['signers']);
  const existing = await ctx.tx.select().from(documentSigner)
    .where(and(eq(documentSigner.organizationId, ctx.organization.id), eq(documentSigner.versionId, input.versionId)));
  if (existing.length + input.signers.length > MAX_SIGNERS) throw refuse('invalid_input', 'too_many_signers', ['signers']);
  const people = new Set(existing.flatMap(signer => (signer.personId ? [signer.personId] : [])));
  let position = existing.reduce((max, signer) => Math.max(max, signer.position), 0);
  const added: SignerRow[] = [];
  for (const [index, signer] of input.signers.entries()) {
    const role = signer.role.trim();
    if (!isSignerRole(role)) throw refuse('invalid_input', 'signer_role_invalid', [`signers.${index}.role`]);
    position += 1;
    const id = newId();
    if ('external' in signer) {
      const name = signer.external.name.trim();
      if (name === '' || name.length > 200) throw refuse('invalid_input', 'signer_name_required', [`signers.${index}.external.name`]);
      const [created] = await ctx.tx.insert(documentSigner).values({
        id,
        organizationId: ctx.organization.id,
        documentId: row.id,
        versionId: input.versionId,
        position,
        role,
        personId: null,
        employmentRelationshipId: null,
        legalEntityId: row.legalEntityId,
        externalName: name,
        dataClass: row.dataClass,
        requestId: null,
        requiredBy: actorId(ctx),
      }).returning();
      added.push(created!);
      continue;
    }
    if (!signer.personId && !signer.relationshipId) throw refuse('invalid_input', 'signer_person_required', [`signers.${index}.personId`]);
    const anchors = await resolveAnchors(ctx, { personId: signer.personId ?? null, relationshipId: signer.relationshipId ?? null, legalEntityId: row.legalEntityId });
    const personId = anchors.personId!;
    if (people.has(personId)) throw refuse('invalid_input', 'signer_repeated', [`signers.${index}.personId`]);
    people.add(personId);
    const opened = await openAcceptanceRequest(ctx, {
      document: row,
      person: { personId, relationshipId: anchors.relationshipId, legalEntityId: row.legalEntityId },
      level: signer.level ?? 'simple_signature',
    });
    const [created] = await ctx.tx.insert(documentSigner).values({
      id,
      organizationId: ctx.organization.id,
      documentId: row.id,
      versionId: input.versionId,
      position,
      role,
      personId,
      employmentRelationshipId: anchors.relationshipId,
      legalEntityId: row.legalEntityId,
      externalName: null,
      dataClass: row.dataClass,
      requestId: opened.row.id,
      requiredBy: actorId(ctx),
    }).returning();
    added.push(created!);
  }
  await recordAuditEvent(ctx, {
    action: 'documents.signers.required',
    subject: { kind: documentSignerKind, id: added[0]!.id, legalEntityId: row.legalEntityId, ...(row.personId ? { personId: row.personId } : {}) },
    changes: added.map(signer => ({ table: documentSigner, id: signer.id, fields: [{ column: documentSigner.role, to: signer.role }, documentSigner.personId, documentSigner.externalName, documentSigner.requestId] })),
  });
  const states = await statesOf(ctx, [input.versionId]);
  return statesView(row.id, input.versionId, states.get(input.versionId) ?? []);
}

/**
 * Requires signers of the issued version in force of a Document, under `huvela.documents.manage`
 * for its class: each Person is asked through an Acceptance Request (and told); an external party
 * signs on paper.
 */
export const requireSigners = defineCommand('documents.requireSigners', async (ctx, input: RequireSignersInput): Promise<SignerStates> => {
  const documentId = await documentIdOfVersion(ctx, input.versionId);
  const row = await lockDocument(ctx, documentId);
  await authorizeManage(ctx, { personId: row.personId, relationshipId: row.employmentRelationshipId, legalEntityId: row.legalEntityId }, row.dataClass);
  return addSigners(ctx, row, input);
});

/** The same, for a module that authorized it in its own command (learning's certificate): no documents Permission is asked. */
export async function requireSignersFor(ctx: CommandContext, input: RequireSignersInput): Promise<SignerStates> {
  const documentId = await documentIdOfVersion(ctx, input.versionId);
  return addSigners(ctx, await lockDocument(ctx, documentId), input);
}

// ---------------------------------------------------------------------------------------------
// Recording a signature

export interface RecordSignatureInput extends OnBehalfRecord {
  readonly signerId: Id;
  /** How the signature was given. On paper is the one a person other than the signer records. */
  readonly means: 'on_behalf';
}

/**
 * Records a signer's hand-signed copy, scanned, on their behalf (or that they refused or could not
 * sign), under `huvela.documents.manage` for the Document's class. Returns the version's signers.
 */
export const recordSignature = defineCommand('documents.recordSignature', async (ctx, input: RecordSignatureInput): Promise<SignerStates> => {
  const [signer] = await ctx.tx.select().from(documentSigner)
    .where(and(eq(documentSigner.organizationId, ctx.organization.id), eq(documentSigner.id, input.signerId)));
  if (!signer) throw new HuvelaError('not_found', { params: { subject: 'document_signer' }, message: 'documents: no signer' });
  const row = await lockDocument(ctx, signer.documentId);
  await authorizeManage(ctx, { personId: row.personId, relationshipId: row.employmentRelationshipId, legalEntityId: row.legalEntityId }, row.dataClass);
  if (signer.requestId !== null) {
    const [request] = await ctx.tx.select().from(acceptanceRequest)
      .where(and(eq(acceptanceRequest.organizationId, ctx.organization.id), eq(acceptanceRequest.id, signer.requestId)))
      .for('update');
    await writeOnBehalf(ctx, [{ kind: 'request', row: request! }], input);
  }
  else {
    await writeOnBehalf(ctx, [{ kind: 'signer', row: signer }], input);
  }
  const states = await statesOf(ctx, [signer.versionId]);
  return statesView(row.id, signer.versionId, states.get(signer.versionId) ?? []);
});
