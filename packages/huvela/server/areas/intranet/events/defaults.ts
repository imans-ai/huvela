import { extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';
import { COMMUNICATOR_PROFILE } from '../publications/kinds';
import { MANAGE } from './commands';

export const defaults = defineDefaults([
  extendReferenceProfile({ profile: COMMUNICATOR_PROFILE, version: 2, capabilities: [MANAGE] }),
  extendReferenceProfile({ profile: 'administrator', version: 2, capabilities: [MANAGE] }),
].map(item => ({ ...item, key: `events.${item.key}` })));
