/**
 * What the `requests` group registers at boot, called from its composition file: the subject kind
 * of a Service Request, the Request Type `services.service_approval`, the notification types, the
 * capability `huvela.services.handle` (Grants only: no derived rule makes anyone a Desk Agent), and
 * the request source `services.requests` of My requests.
 */
import { registerCapability } from '../../../kernel/access';
import { registerRequestType } from '../../../kernel/approvals';
import { subjectKinds } from '../../../kernel/ids';
import { registerInboxSource } from '../../../kernel/inbox';
import { registerForYouSource } from '../../../kernel/nav';
import { registerNotificationType } from '../../../kernel/notifications';
import { subscribe } from '../../../kernel/outbox';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { taskCompleted } from '../../../kernel/tasks';
import { SERVICES_HANDLE } from '../desk/kinds';
import { SERVICES_FOR_ME } from '../offer/kinds';
import { registerRequestSource } from '../offer/registry';
import { registerMergeField, registerSubjectAuthorizer } from '../../../kernel/documents';
import { authorizeRequestAttachment } from './attachments';
import { letterFields } from './letters';
import { serviceApprovalType } from './approval';
import { REQUESTS_KEY, opinionKind, requestKind } from './kinds';
import { levelsKind } from './level-settings';
import { autoClose, levelNotices, onAutoClose, onTarget, targetWork } from './level-work';
import { myServiceRequests } from './lenses';
import { REQUEST_NOTIFICATION_TYPES } from './notices';
import { finishOpinion } from './opinions';
import { requesterForYouSource, requesterInboxSource } from './sources';

export function registerRequests(): void {
  subjectKinds.register(requestKind, 'services');
  registerSubjectAuthorizer(requestKind, authorizeRequestAttachment, { perDocument: true });
  registerMergeField(...letterFields);
  subjectKinds.register(levelsKind, 'services');
  subjectKinds.register(opinionKind, 'services');
  registerInboxSource(requesterInboxSource);
  registerForYouSource(requesterForYouSource);
  subscribe(taskCompleted, {
    name: 'services.opinionDone',
    handle: async (ctx, event) => {
      if (event.data.subjectKind === opinionKind) await finishOpinion(ctx, event.data.subjectId, event.data.taskId);
    },
  });
  registerWorkHandler(autoClose, onAutoClose);
  registerWorkHandler(targetWork.due, (ctx, work) => onTarget(ctx, work, 'due'));
  registerWorkHandler(targetWork.missed, (ctx, work) => onTarget(ctx, work, 'missed'));
  registerWorkHandler(targetWork.escalate, (ctx, work) => onTarget(ctx, work, 'escalate'));
  for (const type of Object.values(levelNotices)) registerNotificationType(type);
  registerRequestType(serviceApprovalType);
  for (const type of REQUEST_NOTIFICATION_TYPES) registerNotificationType(type);
  // A Desk Agent reads and writes only under a Grant covering the data subject for the Service's
  // Data Class (ADR 0091): neither the self rule nor the reporting line reaches through this code.
  registerCapability(SERVICES_HANDLE, { owner: 'services', self: 'none', manager: 'none' });
  registerRequestSource({
    id: 'services.requests',
    labelKey: `${REQUESTS_KEY}.source`,
    permission: SERVICES_FOR_ME,
    listMine: (ctx, request) => myServiceRequests(ctx, { scope: request.scope, until: request.until, limit: request.limit }),
  });
}
