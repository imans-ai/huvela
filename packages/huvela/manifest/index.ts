/**
 * The Manifest's navigation, Permissions and suggested Roles, assembled from
 * one fragment per module (`./<module>.ts`) plus the navigation fragment that
 * declares the sections. A module without Permissions or navigation has no
 * fragment.
 */
import { assembleManifest } from './assemble';
import { fragment as navigation } from './navigation';
import { fragment as structure } from './structure';
import { fragment as country } from './country';
import { fragment as rules } from './rules';
import { fragment as calendar } from './calendar';
import { fragment as approvals } from './approvals';
import { fragment as tasks } from './tasks';
import { fragment as inbox } from './inbox';
import { fragment as access } from './access';
import { fragment as audience } from './audience';
import { fragment as questionnaire } from './questionnaire';
import { fragment as devices } from './devices';
import { fragment as customFields } from './custom-fields';
import { fragment as catalog } from './catalog';
import { fragment as documents } from './documents';
import { fragment as notifications } from './notifications';
import { fragment as privacy } from './privacy';
import { fragment as importKernel } from './import';
import { fragment as agenda } from './agenda';
import { fragment as settings } from './settings';
import { fragment as governance } from './governance';
import { fragment as org } from './org';
import { fragment as people } from './people';
import { fragment as timeOff } from './time-off';
import { fragment as timeclock } from './timeclock';
import { fragment as worktime } from './worktime';
import { fragment as pay } from './pay';
import { fragment as benefits } from './benefits';
import { fragment as payroll } from './payroll';
import { fragment as obligations } from './obligations';
import { fragment as compensation } from './compensation';
import { fragment as competencies } from './competencies';
import { fragment as goals } from './goals';
import { fragment as performance } from './performance';
import { fragment as learning } from './learning';
import { fragment as career } from './career';
import { fragment as succession } from './succession';
import { fragment as recruiting } from './recruiting';
import { fragment as journeys } from './journeys';
import { fragment as assets } from './assets';
import { fragment as safety } from './safety';
import { fragment as occupationalHealth } from './occupational-health';
import { fragment as issuance } from './issuance';
import { fragment as wellbeing } from './wellbeing';
import { fragment as services } from './services';
import { fragment as climate } from './climate';
import { fragment as recognition } from './recognition';
import { fragment as assessments } from './assessments';
import { fragment as intranet } from './intranet';
import { fragment as insights } from './insights';

/** Every fragment by module, in assembly order. */
export const fragments = [
  ['navigation', navigation],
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
  ['privacy', privacy],
  ['import', importKernel],
  ['agenda', agenda],
  ['settings', settings],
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
] as const;

export const manifest = assembleManifest(fragments.map(([, fragment]) => fragment));
