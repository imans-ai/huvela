/**
 * What a merge of two Persons does to the Person ids the audit module stores: nothing. Audit events
 * and the access log are immutable evidence; they name the absorbed Person as it was then, which
 * resolves through its tombstone. Registered from the module's composition file.
 */
import { accessLog, auditEvent } from './schema';

// The composition root supplies this policy to the people-port merge registry.
export const auditMergeRepoint = {
  module: 'audit',
  keeps: [auditEvent.personId, accessLog.personIds],
  repoint: async () => {},
};
