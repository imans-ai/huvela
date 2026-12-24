/**
 * The `audience` kernel module's reference defaults, applied on every Organization (A9 of session
 * 17): `huvela.audiences.use` added to the HR generalist and the administrator reference profiles,
 * so that their Grants name the people a preview may show. The communicator profile ships with the
 * intranet.
 */
import { extendReferenceProfile } from '../access';
import { defineDefaults } from '../seeding';

export const defaults = defineDefaults([
  extendReferenceProfile({ profile: 'hr_generalist', version: 1, capabilities: ['huvela.audiences.use'] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: ['huvela.audiences.use'] }),
]);
