/**
 * The shipped onboarding template: the catch-all onboarding Journey Template every Organization
 * gets, edited as a new version or retired. Nine items: HR verifies the start details; the manager
 * chooses a buddy; the manager fills the First-day Brief (five days before the start); equipment
 * (`assets.provide_equipment`); work access (`assets.provide_work_access`); the newcomer accepts
 * the policies; the newcomer completes their profile; the manager holds the welcome conversation on
 * the first day; and the Check-ins at 7, 30, 60 and 90 days (30 and 90 required, 7 and 60
 * optional). Left out on purpose: per-colleague introductions, culture content, reading lists,
 * initial goals and training.
 *
 * Titles carry copy keys; the template name and the fallback titles are in Brazilian Portuguese,
 * the default data locale.
 */
import type { DueRule, ItemOwner, Phase, TemplateDefinition, TemplateItem } from '../engine/domain/model';
import { DEFAULT_MILESTONES } from './domain/model';
import { ACTIONS } from './kinds';

const KEY = 'huvela.journeys.onboarding.template';
const MANAGER: ItemOwner = { kind: 'line_manager', level: 1 };
const HR: ItemOwner = { kind: 'profile_holders', profile: 'hr_generalist' };
const NEWCOMER: ItemOwner = { kind: 'role', role: 'subject' };

const phase = (key: string, title: string): Phase => ({ key, title, titleKey: `${KEY}.phases.${key}` });

const fromStart = (offset: number, direction: 'before' | 'after', unit: 'calendar' | 'business' = 'calendar'): DueRule => ({
  kind: 'reference', reference: 'start_date', offset, unit, direction,
});

function item(key: string, title: string, values: Pick<TemplateItem, 'phase' | 'owner' | 'due' | 'completion'> & { required?: boolean }): TemplateItem {
  return {
    key,
    title,
    titleKey: `${KEY}.items.${key}`,
    phase: values.phase,
    class: 'operational',
    required: values.required ?? true,
    owner: values.owner,
    due: values.due,
    dependsOn: [],
    conditions: [],
    completion: values.completion,
  };
}

const action = (key: string, params: Readonly<Record<string, number>> = {}) => ({ kind: 'action' as const, action: key, params });
const confirmation = { kind: 'confirmation' as const };

const checkIns = DEFAULT_MILESTONES.map(milestone => item(`check_in_${milestone}`, `Acompanhamento de ${milestone} dias`, {
  phase: 'first_months',
  owner: MANAGER,
  due: fromStart(milestone, 'after'),
  completion: action(ACTIONS.checkIn, { milestone }),
  required: milestone === 30 || milestone === 90,
}));

export const ONBOARDING_TEMPLATE: { readonly name: string; readonly definition: TemplateDefinition } = {
  name: 'Integração (padrão)',
  definition: {
    phases: [phase('before_start', 'Antes do início'), phase('first_week', 'Primeira semana'), phase('first_months', 'Primeiros meses')],
    items: [
      item('verify_start', 'Conferir os dados do início', { phase: 'before_start', owner: HR, due: fromStart(10, 'before'), completion: confirmation }),
      item('choose_buddy', 'Escolher um padrinho ou madrinha', { phase: 'before_start', owner: MANAGER, due: fromStart(7, 'before'), completion: action(ACTIONS.buddy) }),
      item('first_day_brief', 'Preencher as orientações do primeiro dia', { phase: 'before_start', owner: MANAGER, due: fromStart(5, 'before'), completion: action(ACTIONS.brief) }),
      item('equipment', 'Providenciar os equipamentos', { phase: 'before_start', owner: HR, due: fromStart(3, 'before'), completion: action('assets.provide_equipment') }),
      item('work_access', 'Providenciar os acessos de trabalho', { phase: 'before_start', owner: HR, due: fromStart(1, 'before'), completion: action('assets.provide_work_access') }),
      item('welcome_conversation', 'Conversa de boas-vindas', { phase: 'first_week', owner: MANAGER, due: fromStart(0, 'after'), completion: confirmation }),
      item('accept_policies', 'Aceitar as políticas da empresa', { phase: 'first_week', owner: NEWCOMER, due: fromStart(5, 'after', 'business'), completion: action(ACTIONS.policies) }),
      item('complete_profile', 'Completar o próprio cadastro', { phase: 'first_week', owner: NEWCOMER, due: fromStart(5, 'after', 'business'), completion: confirmation }),
      ...checkIns,
    ],
  },
};
