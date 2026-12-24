/**
 * The `assessments` area's reference defaults, inserted once into every Organization and left alone
 * once it holds them:
 *
 * - the shipped instrument, "Self-description in five dimensions", as a draft with every locale an
 *   unreviewed translation and no classification: it is offered nowhere until an administrator
 *   records a translation review and makes it available, and in Brazil until a registered
 *   professional records its classification (no translation has been reviewed);
 * - the reference Access Profile `assessments.professional` (`huvela.assessments.apply` and `.use`,
 *   no Data Class: a professional reads a result only as the professional of its Application);
 * - `huvela.assessments.use` added to the employee profile, `huvela.assessments.manage` to the
 *   administrator's. The administrator never gets `.apply`, and no profile opens a result.
 *
 * Read by the composition root.
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../kernel/access';
import { defineDefaults } from '../../kernel/seeding';
import { insertShippedInstrument } from './catalogue';
import { ASSESSMENTS_APPLY, ASSESSMENTS_MANAGE, ASSESSMENTS_USE } from './kinds';

export const defaults = defineDefaults([
  { key: 'instrument.self_description_five', version: 1, insert: ctx => insertShippedInstrument(ctx) },
  defineReferenceProfile({
    key: 'assessments.professional',
    labelKey: 'huvela.assessments.profiles.professional',
    version: 1,
    capabilities: [ASSESSMENTS_USE, ASSESSMENTS_APPLY],
    dataClasses: [],
  }),
  extendReferenceProfile({ profile: 'employee', version: 1, capabilities: [ASSESSMENTS_USE] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: [ASSESSMENTS_MANAGE] }),
]);
