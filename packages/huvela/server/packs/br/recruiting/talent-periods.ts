import { talentPeriods } from '../../../areas/recruiting/ports';
import { implementPort } from '../../../kernel/country/ports';
import { br } from '../pack';

/** These are proposed product periods, not statutory requirements. */
export const brTalentPeriods = implementPort(br, talentPeriods, {
  consentMonths: 12, renewalDays: 30, noticeDays: 30, silenceDays: 60, suppressionReviewMonths: 24,
});
