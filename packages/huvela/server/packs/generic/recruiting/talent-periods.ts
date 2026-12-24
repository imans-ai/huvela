import { talentPeriods } from '../../../areas/recruiting/ports';
import { implementPort } from '../../../kernel/country/ports';
import { generic } from '../pack';

/** Product defaults, not statutory periods. The Brazil pack shares these. */
export const genericTalentPeriods = implementPort(generic, talentPeriods, {
  consentMonths: 12, renewalDays: 30, noticeDays: 30, silenceDays: 60, suppressionReviewMonths: 24,
});
