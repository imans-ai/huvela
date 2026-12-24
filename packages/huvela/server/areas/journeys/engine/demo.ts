/**
 * Operation group `engine`'s part of the `journeys` area's demo, written through the group's own
 * write paths with ids derived from story keys (`journeys:…`):
 *
 * - The shipped catch-all template of each kind (the reference defaults, installed here too so the
 *   story holds them where the defaults were not registered).
 * - The Manaus plant's onboarding template (selection: the Manaus Establishment), with a safety
 *   induction on the plant floor and a conditional item for the forklift operator Job (checking
 *   the operator's licence), tried before the catch-all.
 * - A `proposed` return Journey for the marketing analyst on maternity leave, effective the day
 *   after her leave ends, waiting on the board for HR to release it.
 *
 * The hiring, onboarding, offboarding and move Journeys of the story belong to those groups' parts.
 * A relationship the people area has not seeded is skipped.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { people } from '../../../kernel/people-port';
import type { JourneyKind, TemplateDefinition } from './domain/model';
import { SHIPPED_TEMPLATES } from './defaults';
import { startJourney } from './journeys';
import { installTemplate } from './templates';

/** The Manaus plant's onboarding, in Brazilian Portuguese as HR would write it. */
function manausDefinition(story: DemoStory): TemplateDefinition {
  const subject = { kind: 'role', role: 'subject' } as const;
  const manager = { kind: 'line_manager', level: 1 } as const;
  return {
    phases: [
      { key: 'before_start', title: 'Antes do início' },
      { key: 'first_week', title: 'Primeira semana' },
      { key: 'first_month', title: 'Primeiro mês' },
    ],
    items: [
      {
        key: 'uniforms_and_locker', title: 'Separar uniformes e armário', phase: 'before_start', class: 'operational', required: true, owner: manager,
        due: { kind: 'reference', reference: 'start_date', offset: 2, unit: 'business', direction: 'before' }, dependsOn: [], conditions: [], completion: { kind: 'confirmation' },
      },
      {
        key: 'plant_induction', title: 'Integração de segurança no chão de fábrica', phase: 'first_week', class: 'operational', required: true, owner: manager,
        due: { kind: 'reference', reference: 'start_date', offset: 0, unit: 'calendar', direction: 'after' }, dependsOn: [], conditions: [], completion: { kind: 'confirmation' },
      },
      {
        key: 'forklift_licence',
        title: 'Conferir a habilitação de operador de empilhadeira',
        phase: 'first_week',
        class: 'operational',
        required: true,
        owner: manager,
        due: { kind: 'reference', reference: 'start_date', offset: 3, unit: 'business', direction: 'after' },
        dependsOn: ['plant_induction'],
        conditions: [{ kind: 'job', values: [story.id('job:forklift-operator')] }],
        completion: { kind: 'confirmation' },
      },
      {
        key: 'shift_routine', title: 'Conhecer a rotina do turno', phase: 'first_week', class: 'operational', required: true, owner: subject,
        due: { kind: 'reference', reference: 'start_date', offset: 5, unit: 'business', direction: 'after' }, dependsOn: ['plant_induction'], conditions: [], completion: { kind: 'confirmation' },
      },
      {
        key: 'first_month_talk', title: 'Conversa do primeiro mês', phase: 'first_month', class: 'operational', required: true, owner: manager,
        due: { kind: 'reference', reference: 'start_date', offset: 30, unit: 'calendar', direction: 'after' }, dependsOn: [], conditions: [], completion: { kind: 'confirmation' },
      },
    ],
  };
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    for (const kind of Object.keys(SHIPPED_TEMPLATES) as JourneyKind[]) {
      const shipped = SHIPPED_TEMPLATES[kind];
      await installTemplate(ctx, { kind, name: shipped.name, catchAll: true, defaultKey: `engine.template.${kind}`, selection: [], definition: shipped.definition });
    }
    await installTemplate(ctx, {
      id: story.id('journeys:template-manaus-onboarding'),
      kind: 'onboarding',
      name: 'Integração — Fábrica Manaus',
      catchAll: false,
      defaultKey: 'demo.manaus_onboarding',
      selection: [{ kind: 'establishment', values: [story.id('establishment:manaus')] }],
      definition: manausDefinition(story),
    });
    const returning = story.id('relationship:marketing-analyst-on-leave');
    if (!(await people(ctx).employment(ctx, { relationshipId: returning }))) return;
    await startJourney(ctx, {
      id: story.id('journeys:journey-return-maternity'),
      kind: 'return',
      relationshipId: returning,
      trigger: { kind: 'manual', ref: 'demo-return-maternity' },
      referenceDates: { effective_date: story.date({ days: 80 }) },
      proposed: true,
    });
  },
};
