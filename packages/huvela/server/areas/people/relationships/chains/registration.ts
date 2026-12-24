/**
 * What the group registers at boot, called from its composition file: its three Request Types, the
 * check the core group runs before confirming a relationship with a predecessor, the due work that ends the personnel record's purpose after a future last day,
 * the people list's worklist and filter, the Person Record's badges, the manager's Home card, and
 * the reactions to an applied or cancelled termination or reinstatement, whatever applied it.
 */
import { registerRequestType } from '../../../../kernel/approvals';
import { registerHomeCard } from '../../../../kernel/nav';
import { subscribe } from '../../../../kernel/outbox';
import { registerWorkHandler } from '../../../../kernel/scheduler';
import { movementCancelled } from '../../movements/engine/events';
import { registerPeopleListFilter, registerPeopleListWorklist, registerRecordBadges } from '../../identity/persons/ports';
import { movementApplied } from '../core/events';
import { registerConfirmationCheck } from '../core/ports';
import { onEndingApplied, onEndingCancelled } from './ending';
import { leavingReportsCard } from './home';
import { endingBadges, leavingWorklist, successionFilter } from './list';
import { onRelationshipEnded, relationshipEndedWork } from './purpose';
import { entityTransferRequest, reinstatementRequest, terminationRequest } from './request-types';
import { chainConfirmationCheck } from './successors';

export function registerRelationshipsChains(): void {
  registerRequestType(terminationRequest);
  registerRequestType(reinstatementRequest);
  registerRequestType(entityTransferRequest);
  registerConfirmationCheck(chainConfirmationCheck);
  registerWorkHandler(relationshipEndedWork, onRelationshipEnded);
  registerPeopleListWorklist(leavingWorklist);
  registerPeopleListFilter(successionFilter);
  registerRecordBadges(endingBadges);
  registerHomeCard(leavingReportsCard);
  subscribe(movementApplied, { name: 'people.followEndingApplied', handle: (ctx, event) => onEndingApplied(ctx, event.data) });
  subscribe(movementCancelled, { name: 'people.followEndingCancelled', handle: (ctx, event) => onEndingCancelled(ctx, event.data) });
}
