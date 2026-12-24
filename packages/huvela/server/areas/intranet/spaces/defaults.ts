/**
 * Reference defaults of operation group `spaces` of the `intranet` area: the Company Space, built
 * in and one per Organization. It is also created on first use (by
 * the first announcement or event, for one), so an Organization whose defaults never ran still
 * gets it.
 */
import { defineDefaults } from '../../../kernel/seeding';
import { ensureCompanySpace, ensureWelcomeSpace } from './spaces';

export const defaults = defineDefaults([
  {
    key: 'spaces.company_space',
    version: 1,
    async insert(ctx) {
      await ensureCompanySpace(ctx);
    },
  },
  {
    key: 'spaces.welcome_space',
    version: 1,
    async insert(ctx) { await ensureWelcomeSpace(ctx); },
  },
]);
