/**
 * Reference defaults of operation group `engine` of the `journeys` area, inserted once into every
 * Organization and left alone once it holds them. Keys start with the group's name. Joined by the
 * area's `defaults.ts`.
 *
 * - One catch-all Journey Template per kind (`hiring`, `onboarding`, `offboarding`, `move`,
 *   `return`), published, with an empty selection, always tried last: a short list the
 *   Organization edits (a new version) or retires. Its titles carry copy keys; the template name
 *   and the fallback titles are in Brazilian Portuguese, the default data locale.
 * - The Journey capabilities added to the reference profiles: the HR generalist
 *   views and manages Journeys; the administrator also configures templates and waives items.
 */
import { extendReferenceProfile } from '../../../kernel/access';
import { type DefaultItem, defineDefaults } from '../../../kernel/seeding';
import { ONBOARDING_TEMPLATE } from '../onboarding/template';
import type { DueRule, ItemOwner, JourneyKind, Phase, TemplateDefinition, TemplateItem } from './domain/model';
import { HR_PROFILE, JOURNEYS_CONFIGURE, JOURNEYS_MANAGE, JOURNEYS_VIEW, JOURNEYS_WAIVE } from './kinds';
import { installTemplate } from './templates';

const KEY = 'huvela.journeys.engine.defaults';
const MANAGER: ItemOwner = { kind: 'line_manager', level: 1 };
const HR: ItemOwner = { kind: 'profile_holders', profile: HR_PROFILE };

const phase = (kind: JourneyKind, key: string, title: string): Phase => ({ key, title, titleKey: `${KEY}.${kind}.phases.${key}` });

const days = (reference: string, offset: number, direction: 'before' | 'after', unit: 'calendar' | 'business' = 'calendar'): DueRule => ({
  kind: 'reference', reference, offset, unit, direction,
});

function item(kind: JourneyKind, key: string, title: string, values: { phase: string; owner: ItemOwner; due: DueRule | null; dependsOn?: readonly string[] }): TemplateItem {
  return {
    key,
    title,
    titleKey: `${KEY}.${kind}.items.${key}`,
    phase: values.phase,
    class: 'operational',
    required: true,
    owner: values.owner,
    due: values.due,
    dependsOn: values.dependsOn ?? [],
    conditions: [],
    completion: { kind: 'confirmation' },
  };
}

/** The shipped catch-all template of each kind: its name and definition. */
export const SHIPPED_TEMPLATES: Readonly<Record<JourneyKind, { readonly name: string; readonly definition: TemplateDefinition }>> = {
  hiring: {
    name: 'Admissão (padrão)',
    definition: {
      phases: [phase('hiring', 'collection', 'Coleta'), phase('hiring', 'contract', 'Contrato')],
      items: [
        item('hiring', 'collect_documents', 'Conferir dados e documentos', { phase: 'collection', owner: HR, due: days('start_date', 7, 'before') }),
        item('hiring', 'sign_contract', 'Colher a assinatura do contrato', { phase: 'contract', owner: HR, due: days('start_date', 1, 'before'), dependsOn: ['collect_documents'] }),
      ],
    },
  },
  // The onboarding group's shipped template.
  onboarding: ONBOARDING_TEMPLATE,
  offboarding: {
    name: 'Desligamento (padrão)',
    definition: {
      phases: [phase('offboarding', 'handover', 'Passagem de trabalho'), phase('offboarding', 'last_day', 'Último dia')],
      items: [
        item('offboarding', 'handover_plan', 'Combinar a passagem de trabalho', { phase: 'handover', owner: MANAGER, due: days('last_day_worked', 10, 'before') }),
        item('offboarding', 'farewell', 'Despedida da equipe', { phase: 'last_day', owner: MANAGER, due: days('last_day_worked', 0, 'before') }),
      ],
    },
  },
  move: {
    name: 'Movimentação interna (padrão)',
    definition: {
      phases: [phase('move', 'preparation', 'Preparação'), phase('move', 'after_move', 'Depois da mudança')],
      items: [
        item('move', 'brief_new_manager', 'Apresentar a pessoa à nova liderança', { phase: 'preparation', owner: MANAGER, due: days('effective_date', 5, 'before') }),
        item('move', 'settle_in', 'Conversa de acompanhamento', { phase: 'after_move', owner: MANAGER, due: days('effective_date', 14, 'after') }),
      ],
    },
  },
  return: {
    name: 'Retorno (padrão)',
    definition: {
      phases: [phase('return', 'return', 'Retorno')],
      items: [
        item('return', 'welcome_back', 'Receber a pessoa de volta', { phase: 'return', owner: MANAGER, due: days('effective_date', 0, 'after') }),
        item('return', 'catch_up', 'Atualizar a pessoa sobre o que mudou', { phase: 'return', owner: MANAGER, due: days('effective_date', 7, 'after') }),
      ],
    },
  },
};

const templateItems: DefaultItem[] = (Object.keys(SHIPPED_TEMPLATES) as JourneyKind[]).map(kind => ({
  key: `engine.template.${kind}`,
  version: 1,
  async insert(ctx) {
    const shipped = SHIPPED_TEMPLATES[kind];
    await installTemplate(ctx, { kind, name: shipped.name, catchAll: true, defaultKey: `engine.template.${kind}`, selection: [], definition: shipped.definition });
  },
}));

export const defaults = defineDefaults([
  ...templateItems,
  extendReferenceProfile({ profile: 'hr_generalist', version: 1, capabilities: [JOURNEYS_VIEW, JOURNEYS_MANAGE] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: [JOURNEYS_VIEW, JOURNEYS_MANAGE, JOURNEYS_CONFIGURE, JOURNEYS_WAIVE] }),
].map(entry => ({ ...entry, key: entry.key.startsWith('engine.') ? entry.key : `engine.${entry.key}` })));
