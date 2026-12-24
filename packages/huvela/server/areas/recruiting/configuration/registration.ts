/**
 * What the configuration group registers at boot, from its composition file: the subject kinds of
 * its records and how the derived rules reach its capability (a Grant only).
 */
import { registerCapability } from '../../../kernel/access';
import { subjectKinds } from '../../../kernel/ids';
import { RECRUITING_CONFIGURE, closeReasonKind, pipelineTemplateKind, settingsKind } from './kinds';

export function registerConfiguration(): void {
  for (const kind of [settingsKind, pipelineTemplateKind, closeReasonKind]) subjectKinds.register(kind, 'recruiting');
  registerCapability(RECRUITING_CONFIGURE, { owner: 'recruiting', self: 'none', manager: 'none' });
}
