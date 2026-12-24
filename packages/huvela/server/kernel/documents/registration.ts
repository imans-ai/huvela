/**
 * What the documents module registers at boot, called from its composition file: its subject
 * kinds, the document-type Catalog Kind, the Notification types of a Document Request and an
 * Acceptance Request, Document as an Extensible Entity, the built-in Merge Fields, and how far
 * the self and reporting-line rules reach for its capabilities (a person reads their own
 * Documents; a manager reads their reports' Documents of the manager classes; storing and
 * reviewing need a Grant), and how its Person ids move when two Persons are merged.
 */
import { registerCapability } from '../access';
import { registerCatalogKind } from '../catalog';
import { registerCustomFieldEntity } from '../custom-fields';
import { subjectKinds } from '../ids';
import { registerNotificationType } from '../notifications';
import { registerMergeRepoint } from '../people-port';
import {
  MANAGE, VIEW, acceptanceKind, acceptanceRequestKind, acceptanceRequestedType, documentEntity, documentKind, documentPolicyKind, documentRequestKind,
  documentRequestedType, documentSignerKind, documentTemplateKind, documentType,
} from './kinds';
import { documentsMergeRepoint } from './merge';
import { BUILT_IN_FIELDS, registerMergeField } from './templates';

export function registerDocuments(): void {
  subjectKinds.register(documentKind, 'documents');
  subjectKinds.register(documentRequestKind, 'documents');
  subjectKinds.register(acceptanceRequestKind, 'documents');
  subjectKinds.register(acceptanceKind, 'documents');
  subjectKinds.register(documentTemplateKind, 'documents');
  subjectKinds.register(documentPolicyKind, 'documents');
  subjectKinds.register(documentSignerKind, 'documents');
  registerCatalogKind(documentType);
  registerNotificationType(documentRequestedType);
  registerNotificationType(acceptanceRequestedType);
  registerCustomFieldEntity(documentEntity);
  registerMergeField(...BUILT_IN_FIELDS);
  registerCapability(VIEW, { owner: 'documents', self: 'read', manager: 'read' });
  registerCapability(MANAGE, { owner: 'documents', self: 'none', manager: 'none' });
  registerMergeRepoint(documentsMergeRepoint);
}
