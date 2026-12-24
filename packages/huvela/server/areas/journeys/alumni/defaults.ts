/**
 * Reference defaults of operation group `alumni` of the `journeys` area: `null`, or `{ items }` as
 * in a module's `defaults.ts`, each item key starting with the group's name. Joined by the area's
 * `defaults.ts`.
 */
import { extendReferenceProfile } from '../../../kernel/access';
import { catalogStarterItems } from '../../../kernel/catalog';
import { documentType } from '../../../kernel/documents';
import { defineDefaults } from '../../../kernel/seeding';
import { ALUMNI_MANAGE, ALUMNI_TERMS } from './kinds';

export const defaults = defineDefaults([
  ...catalogStarterItems(documentType, [{ code: ALUMNI_TERMS, labelKey: 'huvela.journeys.alumni.terms' }]),
  extendReferenceProfile({ profile: 'hr_generalist', version: 1, capabilities: [ALUMNI_MANAGE] }),
].map(entry => ({ ...entry, key: `alumni.${entry.key}` })));
