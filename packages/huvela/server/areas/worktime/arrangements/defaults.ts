/**
 * Reference defaults of operation group `arrangements` of the `worktime` area: the standard Work
 * Schedule a hire falls back to when its Movement names none (`builtin: 'standard'`), with its Shift
 * Template: Monday to Friday, 08:00 to 17:00 with a one-hour unpaid break that is punched, a punch
 * window of two hours on either side. Pack-neutral: an Organization edits it or names another
 * schedule on each hire. Inserted once into every Organization (unless a hire made it first) and
 * left alone once it is there. Keys start with the group's name. Joined by the area's `defaults.ts`.
 */
import { defineDefaults } from '../../../kernel/seeding';
import { ensureStandardSchedule } from './catalogue';

export const defaults = defineDefaults([
  {
    key: 'arrangements.standard_schedule',
    version: 1,
    async insert(ctx) {
      await ensureStandardSchedule(ctx);
    },
  },
]);
