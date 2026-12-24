/**
 * Reference defaults of operation group `rewards` of the `compensation` area: `null`, or `{ items
 * }` as in a module's `defaults.ts`, each item key starting with the group's name. Joined by the
 * area's `defaults.ts`.
 */
import { extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';
import { MANAGE_CHOICES, OWN_CHOICES } from './programs';

export const defaults = defineDefaults([
  extendReferenceProfile({ profile: 'employee', version: 1, capabilities: [OWN_CHOICES] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: [MANAGE_CHOICES] }),
].map(item => ({ ...item, key: `rewards.${item.key}` })));
