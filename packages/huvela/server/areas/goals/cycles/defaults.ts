/**
 * Reference defaults of operation group `cycles` of the `goals` area, inserted
 * once into every Organization and left alone once it holds them. Item keys start with the group's
 * name. Joined by the area's `defaults.ts`.
 *
 * - The reference Access Profile Goals Steward (`goals.steward`): `huvela.goals.use`, `.manage`,
 *   `.indicators`, `.export` and `.configure`, with `directory`, `employment` and `performance`.
 * - `huvela.goals.use` added to the employee and manager profiles. The HR generalist is deliberately
 *   not given `performance`. `huvela.goals.reopen` and `huvela.goals.confidential` are Grant-only: no
 *   profile carries them, and they reach nothing until a Grant names them.
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';
import { GOALS_CONFIGURE, GOALS_EXPORT, GOALS_INDICATORS, GOALS_MANAGE, GOALS_STEWARD_PROFILE, GOALS_USE } from './kinds';

export const defaults = defineDefaults([
  defineReferenceProfile({
    key: GOALS_STEWARD_PROFILE,
    labelKey: 'huvela.goals.profiles.steward',
    version: 1,
    capabilities: [GOALS_USE, GOALS_MANAGE, GOALS_INDICATORS, GOALS_EXPORT, GOALS_CONFIGURE],
    dataClasses: ['directory', 'employment', 'performance'],
  }),
  extendReferenceProfile({ profile: 'employee', version: 1, capabilities: [GOALS_USE] }),
  extendReferenceProfile({ profile: 'manager', version: 1, capabilities: [GOALS_USE] }),
].map(item => ({ ...item, key: `cycles.${item.key}` })));
