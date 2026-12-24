import { defineReferenceProfile } from '../../kernel/access';
import { defineDefaults } from '../../kernel/seeding';
import { MANAGE, REPORTS, ROSTER, VIEW } from './model';

export const defaults = defineDefaults([
  defineReferenceProfile({ key: 'wellbeing.organiser', labelKey: 'huvela.wellbeing.organiser', version: 1,
    capabilities: [VIEW, MANAGE, ROSTER, REPORTS], dataClasses: ['directory'] }),
]);
