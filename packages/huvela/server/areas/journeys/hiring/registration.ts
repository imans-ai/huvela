/**
 * What the hiring group registers at boot, called from its composition file: the subject kinds of
 * its records and how the derived rules reach its capabilities. HR's hiring capabilities work only
 * through a Grant; `huvela.hiring.participate` is the hire's own part under the self rule, the one
 * capability open to the `pre_hire` Actor Stage (ADR 0081).
 */
import { registerCapability } from '../../../kernel/access';
import { subjectKinds } from '../../../kernel/ids';
import { HIRING_MANAGE, HIRING_PARTICIPATE, HIRING_VIEW, collectionSectionKind, hiringCaseKind, kitDocumentKind } from './kinds';

export function registerHiring(): void {
  for (const kind of [hiringCaseKind, collectionSectionKind, kitDocumentKind]) subjectKinds.register(kind, 'journeys');
  registerCapability(HIRING_VIEW, { owner: 'journeys', self: 'none', manager: 'none' });
  registerCapability(HIRING_MANAGE, { owner: 'journeys', self: 'none', manager: 'none' });
  registerCapability(HIRING_PARTICIPATE, { owner: 'journeys', self: 'write', manager: 'none', stages: ['pre_hire', 'worker'] });
}
