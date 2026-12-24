/**
 * What the changes part of the `requests` group registers at boot, called from the group's
 * composition file: the Request Types of an amendment and of a cancellation. Their subject kind is
 * the request's, registered by the group.
 */
import { registerRequestType } from '../../../../kernel/approvals';
import { amendmentType, cancellationType } from './request-types';

export function registerRequestChanges(): void {
  registerRequestType(amendmentType);
  registerRequestType(cancellationType);
}
