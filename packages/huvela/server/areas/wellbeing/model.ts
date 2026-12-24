import { HuvelaError } from '../../kernel/errors';
import type { OperationContext } from '../../kernel/http';
import { defineSubjectKind } from '../../kernel/ids';
import { TimeZone, today } from '../../kernel/time';

export const VIEW = 'huvela.wellbeing.view';
export const MANAGE = 'huvela.wellbeing.manage';
export const ROSTER = 'huvela.wellbeing.roster';
export const REPORTS = 'huvela.wellbeing.reports';
export const programmeKind = defineSubjectKind('wellbeing_programme');
export const enrolmentKind = defineSubjectKind('wellbeing_enrolment');
export const reportKind = defineSubjectKind('wellbeing_provider_report');

export const CATEGORIES = [
  'physical_activity', 'financial_education', 'social', 'general_talks', 'mental_health_support',
  'addiction', 'smoking_cessation', 'vaccination', 'screening', 'chronic_conditions', 'weight',
] as const;
export const KINDS = ['information', 'enrolment', 'confidential_service'] as const;
export const METRICS = ['participants', 'sessions'] as const;
export type Figures = Partial<Record<typeof METRICS[number], number | '<5'>>;

export const ordinary = (category: typeof CATEGORIES[number]) =>
  category === 'physical_activity' || category === 'financial_education' || category === 'social' || category === 'general_talks';

export const ZONE = TimeZone.parse('UTC');
export const wellbeingToday = (ctx: OperationContext) => today(ctx.clock, ZONE);

export function requirePermission(ctx: OperationContext, permission: Parameters<OperationContext['can']>[0]): void {
  if (!ctx.can(permission)) throw new HuvelaError('no_permission', { params: { permission } });
}

export function refuse(rule: string): never {
  throw new HuvelaError('domain_rule_violated', { params: { rule: `wellbeing.${rule}` }, i18nKey: `huvela.wellbeing.errors.${rule}` });
}
