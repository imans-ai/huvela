import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { documentsOf, type SubjectAuthorizer, storeDocumentFor } from '../../../kernel/documents';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { findVersion } from '../offer/desk-services';
import { auditSubject } from './common';
import { refuse } from './errors';
import { agentReach, requesterReach } from './keys';
import { requestKind } from './kinds';
import { type RequestRow, servicesMessage, servicesRequest, servicesRequestAttachment, servicesRequestEvent } from './schema';

export type RequestAttachmentInput
  = | { readonly name: string; readonly bytes: Uint8Array }
    | { readonly name: string; readonly content: string };

export interface RequestAttachmentView {
  readonly documentId: Id;
  readonly versionId: Id;
  readonly name: string;
}

const attachment = servicesRequestAttachment;

export async function storeAttachments(ctx: CommandContext, row: RequestRow, files: readonly RequestAttachmentInput[] | undefined, messageId: Id | null): Promise<void> {
  if (!files?.length) return;
  const limits = (await findVersion(ctx, row.serviceVersionId)).terms.attachments;
  const invalid = () => refuse('invalid_input', 'attachment_limit', ['attachments']);
  if (!limits || files.length > limits.maxFiles) throw invalid();
  const uploads = files.map((file) => {
    if ('content' in file && (file.content.length > Math.ceil(limits.maxBytes / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(file.content))) throw invalid();
    const bytes = 'bytes' in file ? file.bytes : Buffer.from(file.content, 'base64');
    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > limits.maxBytes) throw invalid();
    return { name: file.name, bytes };
  });
  const changes = [];
  for (const file of uploads) {
    // The owning request carries the Person and relationship anchors. These are not standalone personal Documents.
    const document = await storeDocumentFor(ctx, {
      type: 'other', legalEntityId: row.legalEntityId, dataClass: row.dataClass,
      subject: { kind: requestKind, id: row.id }, file,
    }, { maxBytes: limits.maxBytes });
    const [link] = await ctx.tx.insert(attachment).values({ organizationId: ctx.organization.id, requestId: row.id, messageId, documentId: document.id, dataClass: row.dataClass }).returning();
    changes.push({ table: attachment, id: link!.id, fields: [attachment.documentId, attachment.messageId, attachment.dataClass] });
  }
  await recordAuditEvent(ctx, { action: 'services.request.attachments_stored', subject: auditSubject(row), changes });
}

/** An opaque Document ID grants nothing; the current request and the particular Message decide. */
export const authorizeRequestAttachment: SubjectAuthorizer = async (ctx, { subjectId, documentId }) => {
  const org = ctx.organization.id;
  const [link] = await ctx.tx.select().from(attachment).where(and(eq(attachment.organizationId, org), eq(attachment.requestId, subjectId), eq(attachment.documentId, documentId)));
  if (!link) return 'denied';
  const [row] = await ctx.tx.select().from(servicesRequest).where(and(eq(servicesRequest.organizationId, org), eq(servicesRequest.id, subjectId)));
  if (!row) return 'denied';
  if ((await agentReach(ctx, [row])).has(row.id)) return 'allowed';
  if (!(await requesterReach(ctx, [row])).has(row.id)) return 'denied';
  if (link.messageId === null) return 'allowed';
  const [message] = await ctx.tx.select({ id: servicesMessage.id }).from(servicesMessage).where(and(
    eq(servicesMessage.organizationId, org), eq(servicesMessage.id, link.messageId), eq(servicesMessage.requestId, row.id), eq(servicesMessage.kind, 'reply'),
  ));
  if (!message) return 'denied';
  const [withheld] = await ctx.tx.select({ id: servicesRequestEvent.id }).from(servicesRequestEvent).where(and(
    eq(servicesRequestEvent.organizationId, org), eq(servicesRequestEvent.requestId, row.id), eq(servicesRequestEvent.messageId, message.id), eq(servicesRequestEvent.kind, 'withheld'),
  ));
  return withheld ? 'denied' : 'allowed';
};

export async function requestAttachments(ctx: OperationContext, requestId: Id): Promise<ReadonlyMap<Id | null, readonly RequestAttachmentView[]>> {
  const links = await ctx.tx.select().from(attachment).where(and(eq(attachment.organizationId, ctx.organization.id), eq(attachment.requestId, requestId)));
  const result = new Map<Id | null, RequestAttachmentView[]>();
  if (!links.length) return result;
  const documents = await documentsOf(ctx, { subject: { kind: requestKind, id: requestId } });
  const byId = new Map(documents.map(document => [document.id, document]));
  for (const link of links) {
    const version = byId.get(link.documentId)?.current;
    if (!version) continue;
    const group = result.get(link.messageId) ?? [];
    group.push({ documentId: link.documentId, versionId: version.id, name: version.fileName });
    result.set(link.messageId, group);
  }
  return result;
}
