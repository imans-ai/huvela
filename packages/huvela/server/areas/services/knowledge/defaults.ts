import { extendReferenceProfile } from '../../../kernel/access';
import { catalogStarterItems } from '../../../kernel/catalog';
import { defineDefaults } from '../../../kernel/seeding';
import { KNOWLEDGE_KEY, KNOWLEDGE_WRITE } from './content';
import { articleCategory } from './registration';

export const defaults = defineDefaults([
  ...catalogStarterItems(articleCategory, ['general', 'pay', 'time_off'].map(code => ({ code, labelKey: `${KNOWLEDGE_KEY}.categories.${code}` }))),
  ...['hr_generalist', 'payroll_analyst'].map(profile => extendReferenceProfile({ profile, version: 1, capabilities: [KNOWLEDGE_WRITE] })),
].map(item => ({ ...item, key: `knowledge.${item.key}` })));
