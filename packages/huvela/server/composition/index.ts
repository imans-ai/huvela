/**
 * The composition root (ADR 0010): the one place that sees every module. It
 * runs each module's registration (`./<module>.ts`) once at boot, in the fixed
 * order below, and collects the per-module declarations other kernel modules
 * read (privacy declarations, reference defaults).
 *
 * A module is listed with the parts it has: no line, or no field, means it has none.
 */
import type { Declaration } from '../kernel/privacy';
import type { ModuleDefaults } from '../kernel/seeding';
import { register as outboxRegistration } from './outbox';
import { register as schedulerRegistration } from './scheduler';
import { register as auditRegistration } from './audit';
import { register as structureRegistration } from './structure';
import { register as countryRegistration } from './country';
import { register as rulesRegistration } from './rules';
import { register as periodsRegistration } from './periods';
import { register as calendarRegistration } from './calendar';
import { register as approvalsRegistration } from './approvals';
import { register as tasksRegistration } from './tasks';
import { register as inboxRegistration } from './inbox';
import { register as accessRegistration } from './access';
import { register as audienceRegistration } from './audience';
import { register as questionnaireRegistration } from './questionnaire';
import { register as devicesRegistration } from './devices';
import { register as customFieldsRegistration } from './custom-fields';
import { register as catalogRegistration } from './catalog';
import { register as documentsRegistration } from './documents';
import { register as notificationsRegistration } from './notifications';
import { register as privacyRegistration } from './privacy';
import { register as importRegistration } from './import';
import { register as agendaRegistration } from './agenda';
import { register as actionPlansRegistration } from './action-plans';
import { register as analyticsRegistration } from './analytics';
import { register as governanceRegistration } from './governance';
import { register as orgRegistration } from './org';
import { register as peopleRegistration } from './people';
import { register as timeOffRegistration } from './time-off';
import { register as timeclockRegistration } from './timeclock';
import { register as worktimeRegistration } from './worktime';
import { register as payRegistration } from './pay';
import { register as benefitsRegistration } from './benefits';
import { register as payrollRegistration } from './payroll';
import { register as obligationsRegistration } from './obligations';
import { register as compensationRegistration } from './compensation';
import { register as competenciesRegistration } from './competencies';
import { register as goalsRegistration } from './goals';
import { register as performanceRegistration } from './performance';
import { register as learningRegistration } from './learning';
import { register as careerRegistration } from './career';
import { register as successionRegistration } from './succession';
import { register as recruitingRegistration } from './recruiting';
import { register as journeysRegistration } from './journeys';
import { register as assetsRegistration } from './assets';
import { register as safetyRegistration } from './safety';
import { register as occupationalHealthRegistration } from './occupational-health';
import { register as issuanceRegistration } from './issuance';
import { register as wellbeingRegistration } from './wellbeing';
import { register as servicesRegistration } from './services';
import { register as climateRegistration } from './climate';
import { register as recognitionRegistration } from './recognition';
import { register as assessmentsRegistration } from './assessments';
import { register as intranetRegistration } from './intranet';
import { register as insightsRegistration } from './insights';

import { privacy as auditPrivacy } from '../kernel/audit/privacy';
import { privacy as structurePrivacy } from '../kernel/structure/privacy';
import { privacy as rulesPrivacy } from '../kernel/rules/privacy';
import { privacy as periodsPrivacy } from '../kernel/periods/privacy';
import { privacy as approvalsPrivacy } from '../kernel/approvals/privacy';
import { privacy as tasksPrivacy } from '../kernel/tasks/privacy';
import { privacy as inboxPrivacy } from '../kernel/inbox/privacy';
import { privacy as accessPrivacy } from '../kernel/access/privacy';
import { privacy as audiencePrivacy } from '../kernel/audience/privacy';
import { privacy as questionnairePrivacy } from '../kernel/questionnaire/privacy';
import { privacy as devicesPrivacy } from '../kernel/devices/privacy';
import { privacy as customFieldsPrivacy } from '../kernel/custom-fields/privacy';
import { privacy as documentsPrivacy } from '../kernel/documents/privacy';
import { privacy as notificationsPrivacy } from '../kernel/notifications/privacy';
import { privacy as privacyPrivacy } from '../kernel/privacy/privacy';
import { privacy as importPrivacy } from '../kernel/import/privacy';
import { privacy as agendaPrivacy } from '../kernel/agenda/privacy';
import { privacy as actionPlansPrivacy } from '../kernel/action-plans/privacy';
import { privacy as analyticsPrivacy } from '../kernel/analytics/privacy';
import { privacy as governancePrivacy } from '../areas/governance/privacy';
import { privacy as orgPrivacy } from '../areas/org/privacy';
import { privacy as peoplePrivacy } from '../areas/people/privacy';
import { privacy as timeOffPrivacy } from '../areas/time-off/privacy';
import { privacy as timeclockPrivacy } from '../areas/timeclock/privacy';
import { privacy as worktimePrivacy } from '../areas/worktime/privacy';
import { privacy as payPrivacy } from '../areas/pay/privacy';
import { privacy as benefitsPrivacy } from '../areas/benefits/privacy';
import { privacy as payrollPrivacy } from '../areas/payroll/privacy';
import { privacy as obligationsPrivacy } from '../areas/obligations/privacy';
import { privacy as compensationPrivacy } from '../areas/compensation/privacy';
import { privacy as competenciesPrivacy } from '../areas/competencies/privacy';
import { privacy as goalsPrivacy } from '../areas/goals/privacy';
import { privacy as performancePrivacy } from '../areas/performance/privacy';
import { privacy as learningPrivacy } from '../areas/learning/privacy';
import { privacy as careerPrivacy } from '../areas/career/privacy';
import { privacy as successionPrivacy } from '../areas/succession/privacy';
import { privacy as recruitingPrivacy } from '../areas/recruiting/privacy';
import { privacy as journeysPrivacy } from '../areas/journeys/privacy';
import { privacy as assetsPrivacy } from '../areas/assets/privacy';
import { privacy as safetyPrivacy } from '../areas/safety/privacy';
import { privacy as occupationalHealthPrivacy } from '../areas/occupational-health/privacy';
import { privacy as issuancePrivacy } from '../areas/issuance/privacy';
import { privacy as wellbeingPrivacy } from '../areas/wellbeing/privacy';
import { privacy as servicesPrivacy } from '../areas/services/privacy';
import { privacy as climatePrivacy } from '../areas/climate/privacy';
import { privacy as recognitionPrivacy } from '../areas/recognition/privacy';
import { privacy as assessmentsPrivacy } from '../areas/assessments/privacy';
import { privacy as intranetPrivacy } from '../areas/intranet/privacy';
import { privacy as insightsPrivacy } from '../areas/insights/privacy';

import { defaults as accessDefaults } from '../kernel/access/defaults';
import { defaults as audienceDefaults } from '../kernel/audience/defaults';
import { defaults as documentsDefaults } from '../kernel/documents/defaults';
import { defaults as agendaDefaults } from '../kernel/agenda/defaults';
import { defaults as analyticsDefaults } from '../kernel/analytics/defaults';
import { defaults as governanceDefaults } from '../areas/governance/defaults';
import { defaults as orgDefaults } from '../areas/org/defaults';
import { defaults as peopleDefaults } from '../areas/people/defaults';
import { defaults as timeOffDefaults } from '../areas/time-off/defaults';
import { defaults as timeclockDefaults } from '../areas/timeclock/defaults';
import { defaults as worktimeDefaults } from '../areas/worktime/defaults';
import { defaults as payDefaults } from '../areas/pay/defaults';
import { defaults as benefitsDefaults } from '../areas/benefits/defaults';
import { defaults as payrollDefaults } from '../areas/payroll/defaults';
import { defaults as compensationDefaults } from '../areas/compensation/defaults';
import { defaults as competenciesDefaults } from '../areas/competencies/defaults';
import { defaults as goalsDefaults } from '../areas/goals/defaults';
import { defaults as performanceDefaults } from '../areas/performance/defaults';
import { defaults as learningDefaults } from '../areas/learning/defaults';
import { defaults as careerDefaults } from '../areas/career/defaults';
import { defaults as successionDefaults } from '../areas/succession/defaults';
import { defaults as recruitingDefaults } from '../areas/recruiting/defaults';
import { defaults as journeysDefaults } from '../areas/journeys/defaults';
import { defaults as assetsDefaults } from '../areas/assets/defaults';
import { defaults as safetyDefaults } from '../areas/safety/defaults';
import { defaults as occupationalHealthDefaults } from '../areas/occupational-health/defaults';
import { defaults as issuanceDefaults } from '../areas/issuance/defaults';
import { defaults as wellbeingDefaults } from '../areas/wellbeing/defaults';
import { defaults as servicesDefaults } from '../areas/services/defaults';
import { defaults as climateDefaults } from '../areas/climate/defaults';
import { defaults as recognitionDefaults } from '../areas/recognition/defaults';
import { defaults as assessmentsDefaults } from '../areas/assessments/defaults';
import { defaults as intranetDefaults } from '../areas/intranet/defaults';
import { defaults as insightsDefaults } from '../areas/insights/defaults';

interface ModuleParts {
  readonly name: string;
  readonly register: () => void;
  readonly privacy?: readonly Declaration[];
  readonly defaults?: ModuleDefaults | null;
}

/** Every module with something to compose, in boot order: conventions first, then the kernel by dependency, then areas. */
const MODULES: readonly ModuleParts[] = [
  { name: 'outbox', register: outboxRegistration },
  { name: 'scheduler', register: schedulerRegistration },
  { name: 'audit', register: auditRegistration, privacy: auditPrivacy },
  { name: 'structure', register: structureRegistration, privacy: structurePrivacy },
  { name: 'country', register: countryRegistration },
  { name: 'rules', register: rulesRegistration, privacy: rulesPrivacy },
  { name: 'periods', register: periodsRegistration, privacy: periodsPrivacy },
  { name: 'calendar', register: calendarRegistration },
  { name: 'approvals', register: approvalsRegistration, privacy: approvalsPrivacy },
  { name: 'tasks', register: tasksRegistration, privacy: tasksPrivacy },
  { name: 'inbox', register: inboxRegistration, privacy: inboxPrivacy },
  { name: 'access', register: accessRegistration, privacy: accessPrivacy, defaults: accessDefaults },
  { name: 'audience', register: audienceRegistration, privacy: audiencePrivacy, defaults: audienceDefaults },
  { name: 'questionnaire', register: questionnaireRegistration, privacy: questionnairePrivacy },
  { name: 'devices', register: devicesRegistration, privacy: devicesPrivacy },
  { name: 'custom-fields', register: customFieldsRegistration, privacy: customFieldsPrivacy },
  { name: 'catalog', register: catalogRegistration },
  { name: 'documents', register: documentsRegistration, privacy: documentsPrivacy, defaults: documentsDefaults },
  { name: 'notifications', register: notificationsRegistration, privacy: notificationsPrivacy },
  { name: 'privacy', register: privacyRegistration, privacy: privacyPrivacy },
  { name: 'import', register: importRegistration, privacy: importPrivacy },
  { name: 'agenda', register: agendaRegistration, privacy: agendaPrivacy, defaults: agendaDefaults },
  { name: 'action-plans', register: actionPlansRegistration, privacy: actionPlansPrivacy },
  { name: 'analytics', register: analyticsRegistration, privacy: analyticsPrivacy, defaults: analyticsDefaults },
  { name: 'governance', register: governanceRegistration, privacy: governancePrivacy, defaults: governanceDefaults },
  { name: 'org', register: orgRegistration, privacy: orgPrivacy, defaults: orgDefaults },
  { name: 'people', register: peopleRegistration, privacy: peoplePrivacy, defaults: peopleDefaults },
  { name: 'time-off', register: timeOffRegistration, privacy: timeOffPrivacy, defaults: timeOffDefaults },
  { name: 'timeclock', register: timeclockRegistration, privacy: timeclockPrivacy, defaults: timeclockDefaults },
  { name: 'worktime', register: worktimeRegistration, privacy: worktimePrivacy, defaults: worktimeDefaults },
  { name: 'pay', register: payRegistration, privacy: payPrivacy, defaults: payDefaults },
  { name: 'benefits', register: benefitsRegistration, privacy: benefitsPrivacy, defaults: benefitsDefaults },
  { name: 'payroll', register: payrollRegistration, privacy: payrollPrivacy, defaults: payrollDefaults },
  { name: 'obligations', register: obligationsRegistration, privacy: obligationsPrivacy },
  { name: 'compensation', register: compensationRegistration, privacy: compensationPrivacy, defaults: compensationDefaults },
  { name: 'competencies', register: competenciesRegistration, privacy: competenciesPrivacy, defaults: competenciesDefaults },
  { name: 'goals', register: goalsRegistration, privacy: goalsPrivacy, defaults: goalsDefaults },
  { name: 'performance', register: performanceRegistration, privacy: performancePrivacy, defaults: performanceDefaults },
  { name: 'learning', register: learningRegistration, privacy: learningPrivacy, defaults: learningDefaults },
  { name: 'career', register: careerRegistration, privacy: careerPrivacy, defaults: careerDefaults },
  { name: 'succession', register: successionRegistration, privacy: successionPrivacy, defaults: successionDefaults },
  { name: 'recruiting', register: recruitingRegistration, privacy: recruitingPrivacy, defaults: recruitingDefaults },
  { name: 'journeys', register: journeysRegistration, privacy: journeysPrivacy, defaults: journeysDefaults },
  { name: 'assets', register: assetsRegistration, privacy: assetsPrivacy, defaults: assetsDefaults },
  { name: 'safety', register: safetyRegistration, privacy: safetyPrivacy, defaults: safetyDefaults },
  { name: 'occupational-health', register: occupationalHealthRegistration, privacy: occupationalHealthPrivacy, defaults: occupationalHealthDefaults },
  { name: 'issuance', register: issuanceRegistration, privacy: issuancePrivacy, defaults: issuanceDefaults },
  { name: 'wellbeing', register: wellbeingRegistration, privacy: wellbeingPrivacy, defaults: wellbeingDefaults },
  { name: 'services', register: servicesRegistration, privacy: servicesPrivacy, defaults: servicesDefaults },
  { name: 'climate', register: climateRegistration, privacy: climatePrivacy, defaults: climateDefaults },
  { name: 'recognition', register: recognitionRegistration, privacy: recognitionPrivacy, defaults: recognitionDefaults },
  { name: 'assessments', register: assessmentsRegistration, privacy: assessmentsPrivacy, defaults: assessmentsDefaults },
  { name: 'intranet', register: intranetRegistration, privacy: intranetPrivacy, defaults: intranetDefaults },
  { name: 'insights', register: insightsRegistration, privacy: insightsPrivacy, defaults: insightsDefaults },
];

/** Module names in boot order. */
export const moduleNames = MODULES.map(module => module.name);

/** Every module's Processing Registry declarations, tagged with the module that made them. */
export const privacyDeclarations = MODULES.flatMap(module => (module.privacy ?? []).map(declaration => ({ module: module.name, declaration })));

/** Every module's reference defaults (`null` when it has none), in boot order. */
export const moduleDefaults = MODULES.map(module => ({ module: module.name, defaults: module.defaults ?? null }));

let composed = false;

/** Runs every module's registration once, in boot order. Later calls do nothing. */
export function compose(): void {
  if (composed) return;
  composed = true;
  for (const module of MODULES) module.register();
}
