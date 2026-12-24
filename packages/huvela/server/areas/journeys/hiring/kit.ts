/**
 * The Hiring Document Kit, over the documents kernel.
 *
 * The kit's Documents are the Person's with the Legal Entity (the documents kernel anchors a
 * Document to a relationship only once it is confirmed), about the case.
 *
 * - `generateKit(ctx, { caseId })`: HR generates, for each kit item registered for hiring and the
 *   relationship's kind, the Document from the Organization's published template of its type (for
 *   the Organization, about the case), and asks for its signatures: the hire through an Acceptance
 *   Request, and each external signer of the item (a school, a guardian) on paper. An item whose
 *   type has no template waits for the signed copy itself. Items already generated are kept; after
 *   `regenerateKit` (an amended hand-over) they are generated again and signed again.
 * - `recordExternalSignature(ctx, { caseId, kitDocumentId, signerId?, signedDocument, signedOn?,
 *   witnesses?, note? })`: HR records a hand-signed copy, scanned: the hire's (the Acceptance
 *   recorded on their behalf) or an external signer's; for an item without a template, the signed
 *   copy becomes its Document. Nobody accepts in the app on someone else's behalf (ADR 0081).
 *
 * A kit document is complete when every signer signed, in the app or on paper; the hire signs in
 * the app through the documents kernel's own acceptance.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { capability, portFor } from '../../../kernel/country';
import {
  type DocumentFile, type SignerStates, generateDocumentFor, recordOnBehalfFor, recordSignature, requireSignersFor, signerFacts, storeDocumentFor, templatesOfType,
} from '../../../kernel/documents';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { relationshipsOf } from '../../people';
import { type KitItemDefinition, kitItemsOf } from '../engine/ports';
import { type CaseRow, auditSubject, authorizeHr, findCase, openCaseRow } from './cases';
import type { KitState, SigningMethod } from './domain/model';
import { HIRING_MANAGE, hiringCaseKind, kitDocumentKind, notFound, refuse } from './kinds';
import { hiringPort } from './ports';
import { journeysKitDocument } from './schema';

export type KitRow = typeof journeysKitDocument.$inferSelect;

/** The kit items a relationship of the case's kind gets. */
export async function kitItemsFor(ctx: OperationContext, row: Pick<CaseRow, 'kind' | 'legalEntityId' | 'relationshipId' | 'personId' | 'originalStart'>): Promise<readonly KitItemDefinition[]> {
  const base = kitItemsOf('onboarding').filter(item => !item.kinds || (row.kind !== null && item.kinds.includes(row.kind)));
  if (!row.kind || !row.legalEntityId || !row.relationshipId) return base;
  const relationship = (await relationshipsOf(ctx, { personId: row.personId })).find(item => item.id === row.relationshipId);
  const on = relationship?.start ?? row.originalStart;
  if (!on) return base;
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  if (capability(entity, hiringPort, on).level === 'unsupported') return base;
  const [facts] = await people(ctx).relationshipFacts(ctx, { on, relationshipIds: [row.relationshipId] });
  const items = new Map(base.map(item => [item.key, item]));
  for (const item of portFor(entity, hiringPort, on).kitFor({ kind: row.kind, facts: facts ?? null })) items.set(item.key, item);
  return [...items.values()];
}

export async function kitRowsOf(ctx: OperationContext, caseIds: readonly Id[]): Promise<KitRow[]> {
  if (caseIds.length === 0) return [];
  return ctx.tx.select().from(journeysKitDocument)
    .where(and(eq(journeysKitDocument.organizationId, ctx.organization.id), inArray(journeysKitDocument.caseId, [...caseIds])))
    .orderBy(journeysKitDocument.createdAt);
}

/** The live documents of a kit (neither superseded nor void). */
export const liveKit = (rows: readonly KitRow[]) => rows.filter(item => item.state === 'pending' || item.state === 'complete');

/** The signers of the generated kit documents, by version. */
export async function signersOf(ctx: OperationContext, rows: readonly KitRow[]): Promise<ReadonlyMap<Id, SignerStates>> {
  const versionIds = rows.map(item => item.versionId).filter((id): id is Id => id !== null);
  const states = await signerFacts(ctx, { versionIds });
  return new Map(states.map(state => [state.versionId, state]));
}

/** A kit document's state as it stands: a generated one is complete once every signer signed. */
export function kitStateOf(row: KitRow, signers: ReadonlyMap<Id, SignerStates>): KitState {
  if (row.state !== 'pending' || row.versionId === null) return row.state;
  return signers.get(row.versionId)?.complete ? 'complete' : 'pending';
}

const kitSubject = (row: CaseRow, kit: KitRow) => ({ ...auditSubject(row), kind: kitDocumentKind, id: kit.id });

/** Generates one kit item's Document and asks for its signatures, or leaves it waiting for the signed copy. */
async function generateItem(ctx: CommandContext, row: CaseRow, item: KitItemDefinition): Promise<KitRow> {
  const [template] = await templatesOfType(ctx, { type: item.documentType });
  let documentId: Id | null = null;
  let versionId: Id | null = null;
  if (template) {
    const document = await generateDocumentFor(ctx, {
      templateId: template.templateId,
      templateVersionId: template.versionId,
      personId: row.personId,
      legalEntityId: row.legalEntityId!,
      subject: { kind: hiringCaseKind, id: row.id },
    });
    documentId = document.id;
    versionId = document.current?.id ?? null;
    if (versionId) {
      await requireSignersFor(ctx, {
        versionId,
        signers: [
          { role: 'subject', personId: row.personId },
          ...(item.externalSigners ?? []).map(role => ({ role, external: { name: role } })),
        ],
      });
    }
  }
  const [created] = await ctx.tx.insert(journeysKitDocument).values({
    organizationId: ctx.organization.id,
    caseId: row.id,
    personId: row.personId,
    relationshipId: row.relationshipId!,
    legalEntityId: row.legalEntityId!,
    itemKey: item.key,
    documentType: item.documentType,
    documentId,
    versionId,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'journeys.kit_document.generated',
    subject: kitSubject(row, created!),
    changes: [{ table: journeysKitDocument, id: created!.id, fields: [journeysKitDocument.itemKey, journeysKitDocument.documentId] }],
  });
  return created!;
}

export interface KitChanged {
  readonly caseId: Id;
  /** The kit documents generated by this call. */
  readonly generated: readonly Id[];
  readonly version: number;
}

/** Generates the items the kit still lacks, for the command, the hand-over and the demo. */
export async function generateMissing(ctx: CommandContext, row: CaseRow): Promise<Id[]> {
  const live = liveKit(await kitRowsOf(ctx, [row.id]));
  const generated: Id[] = [];
  for (const item of await kitItemsFor(ctx, row)) {
    if (live.some(kit => kit.itemKey === item.key)) continue;
    generated.push((await generateItem(ctx, row, item)).id);
  }
  return generated;
}

export const generateKit = defineCommand('journeys.generateKit', async (ctx, input: { caseId: Id }): Promise<KitChanged> => {
  const row = await openCaseRow(ctx, input.caseId);
  await authorizeHr(ctx, row);
  const generated = await generateMissing(ctx, row);
  if (generated.length === 0) throw refuse('domain_rule_violated', 'kit_complete');
  return { caseId: row.id, generated, version: row.version };
});

/**
 * Supersedes every live kit document (the hand-over was amended: a changed term is signed
 * again) and generates the kit anew; returns what was generated.
 */
export async function regenerateKit(ctx: CommandContext, row: CaseRow, reason: string): Promise<Id[]> {
  const live = liveKit(await kitRowsOf(ctx, [row.id]));
  if (live.length === 0) return [];
  for (const kit of live) {
    await ctx.tx.update(journeysKitDocument).set({ state: 'superseded', supersededAt: ctx.clock.now(), version: kit.version + 1 })
      .where(and(eq(journeysKitDocument.organizationId, ctx.organization.id), eq(journeysKitDocument.id, kit.id)));
    await recordAuditEvent(ctx, {
      action: 'journeys.kit_document.superseded',
      subject: kitSubject(row, kit),
      reason,
      changes: [{ table: journeysKitDocument, id: kit.id, fields: [{ column: journeysKitDocument.state, from: kit.state, to: 'superseded' }] }],
    });
  }
  return generateMissing(ctx, row);
}

export interface RecordExternalSignatureInput {
  readonly caseId: Id;
  readonly kitDocumentId: Id;
  /** The signer of a generated document whose paper signature is recorded; none for an item without a template. */
  readonly signerId?: Id | null;
  /** The scanned signed copy. */
  readonly signedDocument: { readonly file: DocumentFile; readonly title?: string | null };
  /** The date on the paper; default today, never later. */
  readonly signedOn?: LocalDate | null;
  readonly witnesses?: readonly string[] | null;
  readonly note?: string | null;
}

export interface KitDocumentChanged {
  readonly caseId: Id;
  readonly kitDocumentId: Id;
  readonly state: KitState;
  readonly version: number;
}

async function lockKit(ctx: CommandContext, row: CaseRow, id: Id): Promise<KitRow> {
  const [kit] = await ctx.tx.select().from(journeysKitDocument)
    .where(and(eq(journeysKitDocument.organizationId, ctx.organization.id), eq(journeysKitDocument.id, id), eq(journeysKitDocument.caseId, row.id)))
    .for('update');
  if (!kit) throw notFound('journeys_kit_document');
  return kit;
}

/** Records the paper signature, for the command and the demo. */
export async function writeExternalSignature(ctx: CommandContext, row: CaseRow, kit: KitRow, input: Omit<RecordExternalSignatureInput, 'caseId' | 'kitDocumentId'>): Promise<KitRow> {
  if (kit.state !== 'pending') throw refuse('domain_rule_violated', 'kit_document_closed', ['kitDocumentId']);
  const paper = { outcome: 'signed' as const, signedDocument: input.signedDocument, signedOn: input.signedOn ?? null, witnesses: input.witnesses ?? null, note: input.note ?? null };
  let values: Partial<KitRow>;
  if (kit.versionId === null) {
    const stored = await storeDocumentFor(ctx, {
      type: kit.documentType,
      personId: row.personId,
      legalEntityId: row.legalEntityId,
      subject: { kind: hiringCaseKind, id: row.id },
      dataClass: 'employment',
      title: input.signedDocument.title ?? null,
      file: input.signedDocument.file,
    });
    values = { documentId: stored.id, versionId: stored.current?.id ?? null, state: 'complete', method: 'on_paper', signedOn: input.signedOn ?? null, completedAt: ctx.clock.now() };
  }
  else {
    if (!input.signerId) throw refuse('invalid_input', 'signer_required', ['signerId']);
    const states = (await signersOf(ctx, [kit])).get(kit.versionId);
    const signer = states?.signers.find(item => item.id === input.signerId);
    if (!signer) throw refuse('invalid_input', 'signer_unknown', ['signerId']);
    if (signer.state !== 'pending') throw refuse('domain_rule_violated', 'signer_answered', ['signerId']);
    if (signer.requestId) await recordOnBehalfFor(ctx, { ...paper, acceptanceIds: [signer.requestId] });
    else await recordSignature(ctx, { ...paper, signerId: signer.id, means: 'on_behalf' });
    const after = (await signersOf(ctx, [kit])).get(kit.versionId);
    values = after?.complete ? { state: 'complete', method: methodOf(after), signedOn: input.signedOn ?? null, completedAt: ctx.clock.now() } : {};
  }
  const [updated] = await ctx.tx.update(journeysKitDocument).set({ ...values, version: kit.version + 1 })
    .where(and(eq(journeysKitDocument.organizationId, ctx.organization.id), eq(journeysKitDocument.id, kit.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'journeys.kit_document.signature_recorded',
    subject: kitSubject(row, kit),
    changes: [{ table: journeysKitDocument, id: kit.id, fields: [{ column: journeysKitDocument.state, from: kit.state, to: updated!.state }, journeysKitDocument.documentId] }],
  });
  return updated!;
}

/** How a complete document was signed: on paper when any signer's signature was recorded on their behalf. */
function methodOf(states: SignerStates): SigningMethod {
  return states.signers.some(signer => signer.means === 'on_behalf') ? 'on_paper' : 'in_app';
}

export const recordExternalSignature = defineCommand('journeys.recordExternalSignature', async (ctx, input: RecordExternalSignatureInput): Promise<KitDocumentChanged> => {
  const row = await findCase(ctx, input.caseId, { lock: true });
  if (row.state === 'cancelled') throw refuse('domain_rule_violated', 'case_cancelled');
  await authorizeHr(ctx, row, HIRING_MANAGE);
  const kit = await lockKit(ctx, row, input.kitDocumentId);
  ctx.expectVersion(kit.version);
  const after = await writeExternalSignature(ctx, row, kit, input);
  return { caseId: row.id, kitDocumentId: after.id, state: after.state, version: after.version };
});
