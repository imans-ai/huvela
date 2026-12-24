/**
 * Every module's demo seed, in boot order, read by the demo runner. A module with demo facts keeps
 * them in its own `demo.ts` and is listed here.
 */
import { demo as structure } from '../kernel/structure/demo';
import { demo as rules } from '../kernel/rules/demo';
import { demo as periods } from '../kernel/periods/demo';
import { demo as calendar } from '../kernel/calendar/demo';
import { demo as approvals } from '../kernel/approvals/demo';
import { demo as tasks } from '../kernel/tasks/demo';
import { demo as inbox } from '../kernel/inbox/demo';
import { demo as access } from '../kernel/access/demo';
import { demo as audience } from '../kernel/audience/demo';
import { demo as questionnaire } from '../kernel/questionnaire/demo';
import { demo as customFields } from '../kernel/custom-fields/demo';
import { demo as catalog } from '../kernel/catalog/demo';
import { demo as documents } from '../kernel/documents/demo';
import { demo as notifications } from '../kernel/notifications/demo';
import { demo as privacy } from '../kernel/privacy/demo';
import { demo as importKernel } from '../kernel/import/demo';
import { demo as agenda } from '../kernel/agenda/demo';
import { demo as analytics } from '../kernel/analytics/demo';
import { demo as governance } from '../areas/governance/demo';
import { demo as org } from '../areas/org/demo';
import { demo as people } from '../areas/people/demo';
import { demo as timeOff } from '../areas/time-off/demo';
import { demo as timeclock } from '../areas/timeclock/demo';
import { demo as worktime } from '../areas/worktime/demo';
import { demo as pay } from '../areas/pay/demo';
import { demo as benefits } from '../areas/benefits/demo';
import { demo as payroll } from '../areas/payroll/demo';
import { demo as obligations } from '../areas/obligations/demo';
import { demo as compensation } from '../areas/compensation/demo';
import { demo as competencies } from '../areas/competencies/demo';
import { demo as goals } from '../areas/goals/demo';
import { demo as performance } from '../areas/performance/demo';
import { demo as learning } from '../areas/learning/demo';
import { demo as career } from '../areas/career/demo';
import { demo as succession } from '../areas/succession/demo';
import { demo as recruiting } from '../areas/recruiting/demo';
import { demo as journeys } from '../areas/journeys/demo';
import { demo as assets } from '../areas/assets/demo';
import { demo as safety } from '../areas/safety/demo';
import { demo as occupationalHealth } from '../areas/occupational-health/demo';
import { demo as issuance } from '../areas/issuance/demo';
import { demo as wellbeing } from '../areas/wellbeing/demo';
import { demo as services } from '../areas/services/demo';
import { demo as climate } from '../areas/climate/demo';
import { demo as recognition } from '../areas/recognition/demo';
import { demo as assessments } from '../areas/assessments/demo';
import { demo as intranet } from '../areas/intranet/demo';
import { demo as insights } from '../areas/insights/demo';

export const demoSeeds = [
  { module: 'structure', demo: structure },
  { module: 'rules', demo: rules },
  { module: 'periods', demo: periods },
  { module: 'calendar', demo: calendar },
  { module: 'approvals', demo: approvals },
  { module: 'tasks', demo: tasks },
  { module: 'inbox', demo: inbox },
  { module: 'access', demo: access },
  { module: 'audience', demo: audience },
  { module: 'questionnaire', demo: questionnaire },
  { module: 'custom-fields', demo: customFields },
  { module: 'catalog', demo: catalog },
  { module: 'documents', demo: documents },
  { module: 'notifications', demo: notifications },
  { module: 'privacy', demo: privacy },
  { module: 'import', demo: importKernel },
  { module: 'agenda', demo: agenda },
  { module: 'analytics', demo: analytics },
  { module: 'governance', demo: governance },
  { module: 'org', demo: org },
  { module: 'people', demo: people },
  { module: 'time-off', demo: timeOff },
  { module: 'timeclock', demo: timeclock },
  { module: 'worktime', demo: worktime },
  { module: 'pay', demo: pay },
  { module: 'benefits', demo: benefits },
  { module: 'payroll', demo: payroll },
  { module: 'obligations', demo: obligations },
  { module: 'compensation', demo: compensation },
  { module: 'competencies', demo: competencies },
  { module: 'goals', demo: goals },
  { module: 'performance', demo: performance },
  { module: 'learning', demo: learning },
  { module: 'career', demo: career },
  { module: 'succession', demo: succession },
  { module: 'recruiting', demo: recruiting },
  { module: 'journeys', demo: journeys },
  { module: 'assets', demo: assets },
  { module: 'safety', demo: safety },
  { module: 'occupational-health', demo: occupationalHealth },
  { module: 'issuance', demo: issuance },
  { module: 'wellbeing', demo: wellbeing },
  { module: 'services', demo: services },
  { module: 'climate', demo: climate },
  { module: 'recognition', demo: recognition },
  { module: 'assessments', demo: assessments },
  { module: 'intranet', demo: intranet },
  { module: 'insights', demo: insights },
] as const;
