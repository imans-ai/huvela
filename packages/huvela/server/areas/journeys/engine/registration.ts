/**
 * What the engine group registers at boot, called from its composition file: the subject kinds of
 * its records, and how the derived rules reach its capabilities. HR's Journey capabilities work
 * only through a Grant (no self or reporting-line reach): a person reads their own Journeys under
 * `huvela.self.use` and a manager their reports' under `huvela.team.use`, the shared codes.
 */
import { registerCapability } from '../../../kernel/access';
import { subjectKinds } from '../../../kernel/ids';
import { JOURNEYS_CONFIGURE, JOURNEYS_MANAGE, JOURNEYS_VIEW, JOURNEYS_WAIVE, journeyKind, templateKind, templateVersionKind } from './kinds';

export function registerEngine(): void {
  for (const kind of [templateKind, templateVersionKind, journeyKind]) subjectKinds.register(kind, 'journeys');
  registerCapability(JOURNEYS_VIEW, { owner: 'journeys', self: 'none', manager: 'none' });
  registerCapability(JOURNEYS_MANAGE, { owner: 'journeys', self: 'none', manager: 'none' });
  registerCapability(JOURNEYS_CONFIGURE, { owner: 'journeys', self: 'none', manager: 'none' });
  registerCapability(JOURNEYS_WAIVE, { owner: 'journeys', self: 'none', manager: 'none' });
}
