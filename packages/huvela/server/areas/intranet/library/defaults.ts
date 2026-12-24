import { extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';
import { COMMUNICATOR_PROFILE } from '../publications/kinds';
import { MANAGE_LIBRARY } from './access';

export const defaults = defineDefaults([
  extendReferenceProfile({ profile: COMMUNICATOR_PROFILE, version: 3, capabilities: [MANAGE_LIBRARY] }),
  extendReferenceProfile({ profile: 'administrator', version: 3, capabilities: [MANAGE_LIBRARY] }),
].map(item => ({ ...item, key: `library.${item.key}` })));
