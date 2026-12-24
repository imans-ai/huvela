/**
 * The client registration list: every module's client entry point, in boot order, so that the
 * frames that collect contributions (Home cards today; Person Record tabs and the rest later) see
 * every module. A module with nothing to offer the client has no entry point.
 *
 * What an entry may export for collection is `ClientEntry` (`app/kernel/screens`). The `nav`
 * entry is not listed: it is the frame that reads this list, and contributes its own cards.
 */
import * as time from './kernel/time';
import * as quantities from './kernel/quantities';
import * as peoplePort from './kernel/people-port';
import * as structure from './kernel/structure';
import * as country from './kernel/country';
import * as rules from './kernel/rules';
import * as calendar from './kernel/calendar';
import * as approvals from './kernel/approvals';
import * as tasks from './kernel/tasks';
import * as inbox from './kernel/inbox';
import * as access from './kernel/access';
import * as audience from './kernel/audience';
import * as questionnaire from './kernel/questionnaire';
import * as devices from './kernel/devices';
import * as customFields from './kernel/custom-fields';
import * as catalog from './kernel/catalog';
import * as documents from './kernel/documents';
import * as notifications from './kernel/notifications';
import * as importKernel from './kernel/import';
import * as agenda from './kernel/agenda';
import * as actionPlans from './kernel/action-plans';
import * as analytics from './kernel/analytics';
import * as governance from './areas/governance';
import * as org from './areas/org';
import * as people from './areas/people';
import * as timeOff from './areas/time-off';
import * as timeclock from './areas/timeclock';
import * as worktime from './areas/worktime';
import * as pay from './areas/pay';
import * as benefits from './areas/benefits';
import * as payroll from './areas/payroll';
import * as obligations from './areas/obligations';
import * as compensation from './areas/compensation';
import * as competencies from './areas/competencies';
import * as goals from './areas/goals';
import * as performance from './areas/performance';
import * as learning from './areas/learning';
import * as career from './areas/career';
import * as succession from './areas/succession';
import * as recruiting from './areas/recruiting';
import * as journeys from './areas/journeys';
import * as assets from './areas/assets';
import * as safety from './areas/safety';
import * as occupationalHealth from './areas/occupational-health';
import * as issuance from './areas/issuance';
import * as wellbeing from './areas/wellbeing';
import * as services from './areas/services';
import * as climate from './areas/climate';
import * as recognition from './areas/recognition';
import * as assessments from './areas/assessments';
import * as intranet from './areas/intranet';
import * as insights from './areas/insights';

pay.registerMyPaySection(compensation.totalRewardSection);
benefits.registerMyBenefitsSection(compensation.electionSection);
benefits.registerMyBenefitsSection(compensation.totalRewardSection);

/** Every client entry by module, in boot order. */
export const clientEntries: readonly (readonly [string, object])[] = [
  ['time', time],
  ['quantities', quantities],
  ['people-port', peoplePort],
  ['structure', structure],
  ['country', country],
  ['rules', rules],
  ['calendar', calendar],
  ['approvals', approvals],
  ['tasks', tasks],
  ['inbox', inbox],
  ['access', access],
  ['audience', audience],
  ['questionnaire', questionnaire],
  ['devices', devices],
  ['custom-fields', customFields],
  ['catalog', catalog],
  ['documents', documents],
  ['notifications', notifications],
  ['import', importKernel],
  ['agenda', agenda],
  ['action-plans', actionPlans],
  ['analytics', analytics],
  ['governance', governance],
  ['org', org],
  ['people', people],
  ['time-off', timeOff],
  ['timeclock', timeclock],
  ['worktime', worktime],
  ['pay', pay],
  ['benefits', benefits],
  ['payroll', payroll],
  ['obligations', obligations],
  ['compensation', compensation],
  ['competencies', competencies],
  ['goals', goals],
  ['performance', performance],
  ['learning', learning],
  ['career', career],
  ['succession', succession],
  ['recruiting', recruiting],
  ['journeys', journeys],
  ['assets', assets],
  ['safety', safety],
  ['occupational-health', occupationalHealth],
  ['issuance', issuance],
  ['wellbeing', wellbeing],
  ['services', services],
  ['climate', climate],
  ['recognition', recognition],
  ['assessments', assessments],
  ['intranet', intranet],
  ['insights', insights],
];
