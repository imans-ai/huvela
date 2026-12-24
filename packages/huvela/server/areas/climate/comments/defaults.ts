import { defineReferenceProfile } from '../../../kernel/access';
import { defineDefaults } from '../../../kernel/seeding';
import { COMMENT_REVIEW, COMMENT_REVIEWER_PROFILE } from './policy';

export const defaults = defineDefaults([
  defineReferenceProfile({
    key: COMMENT_REVIEWER_PROFILE,
    labelKey: 'huvela.climateComments.profile',
    version: 1,
    capabilities: [COMMENT_REVIEW],
    dataClasses: ['employment'],
  }),
].map(item => ({ ...item, key: `comments.${item.key}` })));
