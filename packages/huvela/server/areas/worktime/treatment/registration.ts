/**
 * What the `treatment` group registers at boot, from its composition part: subject kinds, the
 * justification-reason Catalog, the Request Types `worktime.treatment` and
 * `worktime.declared_time`, the notification types, and the area's own capability for the worker's
 * and the manager's writes, `huvela.time.request` (the self rule writes about one's own
 * relationships, the reporting line about current reports; the shared `huvela.self.use` and
 * `huvela.team.use` stay the `access` kernel's). The calculation's treatment source and the Contest
 * findings are registered by the composition part itself.
 */
import { registerCapability } from '../../../kernel/access';
import { registerRequestType } from '../../../kernel/approvals';
import { registerCatalogKind } from '../../../kernel/catalog';
import { subjectKinds } from '../../../kernel/ids';
import { registerNotificationType } from '../../../kernel/notifications';
import { justificationReason } from './catalogs';
import { contestKind, declaredTimeKind, justificationKind, treatmentRequestKind } from './kinds';
import { contestAnsweredType, treatmentByOtherType, treatmentDecidedType } from './notices';
import { declaredTimeRequestType, treatmentRequestType } from './request-types';
import { REQUEST_CAPABILITY } from './shared';

export function registerTreatment(): void {
  for (const kind of [treatmentRequestKind, declaredTimeKind, contestKind, justificationKind]) subjectKinds.register(kind, 'worktime');
  registerCatalogKind(justificationReason);
  registerRequestType(treatmentRequestType);
  registerRequestType(declaredTimeRequestType);
  registerNotificationType(treatmentByOtherType);
  registerNotificationType(treatmentDecidedType);
  registerNotificationType(contestAnsweredType);
  registerCapability(REQUEST_CAPABILITY, { owner: 'worktime', self: 'write', manager: 'write' });
}
