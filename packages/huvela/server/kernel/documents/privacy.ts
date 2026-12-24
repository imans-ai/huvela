/**
 * The personal data the `documents` kernel module holds, as Processing Registry declarations. Read
 * by the composition root.
 *
 * A Document is personal data of the Person it is about, of the Data Class it was stored with (any
 * class may appear: a contract, a proof of address, an occupational health certificate). Titles,
 * file names, reasons and the files themselves (in the Host's private storage) carry that class;
 * a request names the class it asks for. They are kept to administer the employment relationship:
 * the contract basis, mapped to its article by the Country Pack (LGPD art. 7º, V; obligations a
 * Document proves may add art. 7º, II).
 * Retention follows labour records (`labour.records`); each Document also keeps the retention rule
 * it was stored with, for the disposal path.
 *
 * The export handler lists every Document about the Person with its versions (names, types, hashes,
 * dates; never storage keys) and every request asked of them. The erase handler, called only by the
 * privacy module's disposal path, deletes the Person's Documents, versions (immutable rows may be
 * deleted whole there), requests and stored files under the Legal Entity disposed of; the Evidence
 * Chain keeps only the hashes.
 *
 * Acceptances are their own activity: the evidence that a Person acknowledged, agreed to or signed
 * a text, kept to prove the employment relationship's agreements (the contract basis; a legal duty
 * to prove an agreement may add art. 7º, II). Their statements, agreed values, address hashes and
 * user agents carry the class of the Document accepted. The export lists every request asked of the
 * Person with what they accepted; the erase handler deletes their Acceptances, requests and
 * member-list rows under the Legal Entity (the Evidence Chain keeps the hashes). A generated
 * version's input snapshot belongs to the Document it made and goes with it.
 *
 * The Acceptance activity also covers the paper records made on a Person's behalf (the
 * witnesses and the note carry the Document's class; the scanned copy is a Document of the
 * Person's) and the Required Signers of a version (an external signer's name carries the
 * Document's class). Both go with the Person's Acceptances, and with the Documents they are of.
 *
 * a version's renditions (`display`, `thumb`) go with the version. A Policy Document's member list
 * (the `document_policy_member` rows, filled by hand or stored from an Audience version at a
 * publication) goes with the Person's Acceptances. The intranet's Follow-up List is declared as a
 * reader of the Acceptance activity: through `acceptanceStates` it reads, per addressed Person,
 * only `accepted`, `pending` or `not_required` for the version in force of one policy; never the
 * level, the instant, the method or earlier versions, and it copies nothing.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { DATA_CLASSES, type ErasureScope, type ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { acceptancesAbout } from './acceptance';
import { onBehalfAbout } from './on-behalf';
import { documentsAbout } from './documents';
import { eraseDocumentRows } from './erasure';
import { requestsAbout } from './requests';
import {
  acceptance, acceptanceOnBehalf, acceptanceRequest, document, documentGeneration, documentPolicyMember, documentRendition, documentRequest, documentSigner,
  documentVersion,
} from './schema';

async function exportOf(ctx: OperationContext, personId: Id): Promise<unknown> {
  return { documents: await documentsAbout(ctx, personId), requests: await requestsAbout(ctx, personId) };
}

async function erase(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const organizationId = ctx.organization.id;
  const documents = await ctx.tx.select({ id: document.id }).from(document)
    .where(and(eq(document.organizationId, organizationId), eq(document.personId, personId), eq(document.legalEntityId, scope.legalEntityId)));
  const ids = documents.map(row => row.id);
  await ctx.tx.delete(documentRequest)
    .where(and(eq(documentRequest.organizationId, organizationId), eq(documentRequest.personId, personId), eq(documentRequest.legalEntityId, scope.legalEntityId)));
  await eraseDocumentRows(ctx, ids);
}

async function exportAcceptances(ctx: OperationContext, personId: Id): Promise<unknown> {
  return { acceptances: await acceptancesAbout(ctx, personId), onBehalf: await onBehalfAbout(ctx, personId) };
}

async function eraseAcceptances(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const organizationId = ctx.organization.id;
  await ctx.tx.delete(acceptance)
    .where(and(eq(acceptance.organizationId, organizationId), eq(acceptance.personId, personId), eq(acceptance.legalEntityId, scope.legalEntityId)));
  await ctx.tx.delete(acceptanceOnBehalf)
    .where(and(eq(acceptanceOnBehalf.organizationId, organizationId), eq(acceptanceOnBehalf.personId, personId), eq(acceptanceOnBehalf.legalEntityId, scope.legalEntityId)));
  // A Person who was asked to sign another Person's Document (a technical responsible) leaves the
  // signer row with their request.
  const requests = await ctx.tx.select({ id: acceptanceRequest.id }).from(acceptanceRequest)
    .where(and(eq(acceptanceRequest.organizationId, organizationId), eq(acceptanceRequest.personId, personId), eq(acceptanceRequest.legalEntityId, scope.legalEntityId)));
  if (requests.length > 0) {
    await ctx.tx.delete(documentSigner)
      .where(and(eq(documentSigner.organizationId, organizationId), inArray(documentSigner.requestId, requests.map(row => row.id))));
  }
  await ctx.tx.delete(acceptanceRequest)
    .where(and(eq(acceptanceRequest.organizationId, organizationId), eq(acceptanceRequest.personId, personId), eq(acceptanceRequest.legalEntityId, scope.legalEntityId)));
  await ctx.tx.delete(documentPolicyMember)
    .where(and(eq(documentPolicyMember.organizationId, organizationId), eq(documentPolicyMember.personId, personId), eq(documentPolicyMember.legalEntityId, scope.legalEntityId)));
}

export const privacy = [
  {
    activity: 'documents.document',
    purposeKey: 'huvela.documents.privacy.document',
    dataClasses: DATA_CLASSES,
    tables: [document, documentVersion, documentGeneration, documentRendition],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: exportOf,
    erase,
  },
  {
    activity: 'documents.acceptance',
    purposeKey: 'huvela.acceptance.privacy.acceptance',
    dataClasses: DATA_CLASSES,
    tables: [acceptanceRequest, acceptance, acceptanceOnBehalf, documentSigner, documentPolicyMember],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: exportAcceptances,
    erase: eraseAcceptances,
    readers: [{ module: 'intranet', port: 'documents.acceptanceStates', purposeKey: 'huvela.acceptance.privacy.follow_up_reader' }],
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
