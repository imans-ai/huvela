/**
 * The `agenda` kernel module's reference defaults. Items about a person are read through Grants
 * (the capability has no self or reporting-line reach), so the profiles that work the DP calendar
 * carry `huvela.agenda.view`: the HR generalist and the payroll analyst, as the log's profile table
 * says (a module extends a profile from its own defaults, never from the access kernel's list). The
 * administrator reaches it through its Host Permission and a Grant. The leave administrator of time
 * off ships with its own area.
 */
import { extendReferenceProfile } from '../access';
import { defineDefaults } from '../seeding';
import { AGENDA_VIEW } from './kinds';

export const defaults = defineDefaults([
  extendReferenceProfile({ profile: 'hr_generalist', version: 1, capabilities: [AGENDA_VIEW] }),
  extendReferenceProfile({ profile: 'payroll_analyst', version: 1, capabilities: [AGENDA_VIEW] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: [AGENDA_VIEW] }),
].map(item => ({ ...item, key: `agenda.${item.key}` })));
