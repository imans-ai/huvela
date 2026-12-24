/**
 * What the group registers at boot, called from its composition file: its subject kinds, the
 * Documents tab's rule, the people list's worklist of uploads waiting for review, the upload guard
 * of the `documents` kernel, the HR alert's Notification type, the renewal due work and the
 * reaction to a confirmed relationship.
 */
import { registerUploadGuard } from '../../../../kernel/documents';
import { subjectKinds } from '../../../../kernel/ids';
import { registerNotificationType } from '../../../../kernel/notifications';
import { subscribe } from '../../../../kernel/outbox';
import { registerWorkHandler } from '../../../../kernel/scheduler';
import { type RecordTabRule, registerPeopleListWorklist, registerRecordTabRule } from '../../identity/persons/ports';
import { relationshipConfirmed } from '../../relationships/core/events';
import { uploadGuard } from './guard';
import { MANAGE, documentRequirementKind, documentTypePolicyKind } from './kinds';
import { pendingReview } from './list';
import { DOCUMENTS_TAB, documentMissingType, documentRenewalWork, onDocumentRenewal, onRelationshipConfirmed } from './raise';

/** The Documents tab: the person themselves, readers of Documents, and HR. */
const documentsTab: RecordTabRule = {
  id: DOCUMENTS_TAB,
  visible: (_ctx, viewer) => viewer.self || viewer.can('huvela.documents.view') || viewer.can(MANAGE),
};

export function registerRequirementsDocuments(): void {
  subjectKinds.register(documentTypePolicyKind, 'people');
  subjectKinds.register(documentRequirementKind, 'people');
  registerRecordTabRule(documentsTab);
  registerPeopleListWorklist(pendingReview);
  registerUploadGuard(uploadGuard);
  registerNotificationType(documentMissingType);
  registerWorkHandler(documentRenewalWork, onDocumentRenewal);
  subscribe(relationshipConfirmed, { name: 'people.requestDocumentsOnConfirmation', handle: onRelationshipConfirmed });
}
