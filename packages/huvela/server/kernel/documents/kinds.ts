/**
 * What the `documents` module declares to other modules: its subject kinds, the document-type
 * Catalog Kind, the Notification type of a request, Document as an Extensible Entity, and the
 * capabilities its reads and writes use.
 */
import { and, eq } from 'drizzle-orm';
import { defineCatalogKind } from '../catalog';
import { defineCustomFieldEntity } from '../custom-fields';
import { defineSubjectKind } from '../ids';
import { defineNotificationType } from '../notifications';
import { document } from './schema';

export const documentKind = defineSubjectKind('document');
export const documentRequestKind = defineSubjectKind('document_request');
export const acceptanceRequestKind = defineSubjectKind('acceptance_request');
export const acceptanceKind = defineSubjectKind('acceptance');
export const documentTemplateKind = defineSubjectKind('document_template');
export const documentPolicyKind = defineSubjectKind('document_policy');
/** One Required Signer of a Document Version. */
export const documentSignerKind = defineSubjectKind('document_signer');

/** Reading Documents about others: under a Grant, the self rule or the reporting line (managers see their classes only). */
export const VIEW = 'huvela.documents.view';
/** Storing, issuing, rejecting and requesting: under a Grant only. */
export const MANAGE = 'huvela.documents.manage';
/** A person's own Documents and requests, and accepting what was asked of them. */
export const SELF = 'huvela.self.use';
/** Creating Document Templates and publishing their versions (Organization settings). */
export const TEMPLATES = 'huvela.templates.manage';
/** Creating Policy Documents, publishing their versions and choosing their member lists (Organization settings). */
export const POLICIES = 'huvela.policies.publish';

/** The type of a Document: a Catalog item, with starter items in the module's defaults. */
export const documentType = defineCatalogKind({
  key: 'documents.document_type',
  labelKey: 'huvela.documents.catalog.document_type',
});

/** The page where a person sees their Documents and requests. */
export const MY_DOCUMENTS_PAGE = '/huvela/me/documents';

/** To the person a Document was requested from: what and by when (mandatory: a deadline they own). */
export const documentRequestedType = defineNotificationType({
  key: 'documents.requested',
  labelKey: 'huvela.documents.notifications.requested.label',
  descriptionKey: 'huvela.documents.notifications.requested.description',
  titleKey: 'huvela.documents.notifications.requested.title',
  bodyKey: 'huvela.documents.notifications.requested.body',
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  params: { dueOn: null },
  link: () => MY_DOCUMENTS_PAGE,
});

/** The page where a person sees what waits for their Acceptance and what they accepted. */
export const MY_ACCEPTANCES_PAGE = '/huvela/me/policies';

/** To the person asked to accept a text (mandatory: an Acceptance assigned to you). */
export const acceptanceRequestedType = defineNotificationType({
  key: 'documents.acceptance_requested',
  labelKey: 'huvela.acceptance.notifications.requested.label',
  descriptionKey: 'huvela.acceptance.notifications.requested.description',
  titleKey: 'huvela.acceptance.notifications.requested.title',
  bodyKey: 'huvela.acceptance.notifications.requested.body',
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  params: { level: null },
  link: () => MY_ACCEPTANCES_PAGE,
});

/** A Document as a record Custom Fields may be added to. */
export const documentEntity = defineCustomFieldEntity({
  key: 'documents.document',
  labelKey: 'huvela.documents.entity',
  capabilities: { read: VIEW, write: MANAGE, export: VIEW },
  anchors: async (ctx, recordId) => {
    const [row] = await ctx.tx.select({ personId: document.personId, relationshipId: document.employmentRelationshipId, legalEntityId: document.legalEntityId })
      .from(document)
      .where(and(eq(document.organizationId, ctx.organization.id), eq(document.id, recordId)));
    return row ?? null;
  },
});
