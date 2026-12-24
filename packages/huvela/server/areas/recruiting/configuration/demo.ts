/**
 * Operation group `configuration`'s part of the `recruiting` area's demo (item 1): the three
 * Pipeline Templates of Grupo Taruvel, in Brazilian Portuguese as HR would write them. The starter
 * close reasons are reference defaults; the settings keep their defaults (requisitions need
 * approval).
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { pipelineTemplates, writePipelineTemplate } from './templates';

/** The ids the other groups' parts open their Openings from. */
export const DEMO_TEMPLATES = {
  operational: 'recruiting:template-operational',
  specialist: 'recruiting:template-specialist',
  internal: 'recruiting:template-internal',
} as const;

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const existing = new Set((await pipelineTemplates(ctx)).map(template => template.id));
    const templates = [
      {
        key: DEMO_TEMPLATES.operational,
        name: 'Operacional',
        description: 'Contratações em volume para a fábrica: triagem rápida, entrevista com a liderança e proposta.',
        stages: [
          { kind: 'sourcing' as const, name: 'Prospecção' },
          { kind: 'application' as const, name: 'Inscrição' },
          { kind: 'screening' as const, name: 'Triagem', expectedDays: 3 },
          { kind: 'interview' as const, name: 'Entrevista com a liderança', expectedDays: 5 },
          { kind: 'decision' as const, name: 'Decisão', expectedDays: 2 },
          { kind: 'offer' as const, name: 'Proposta', expectedDays: 3 },
        ],
      },
      {
        key: DEMO_TEMPLATES.specialist,
        name: 'Especialista',
        description: 'Vagas técnicas e de escritório: duas entrevistas, uma avaliação técnica e a decisão do gestor.',
        stages: [
          { kind: 'application' as const, name: 'Inscrição' },
          { kind: 'screening' as const, name: 'Triagem de currículos', expectedDays: 5 },
          { kind: 'interview' as const, name: 'Entrevista com RH', expectedDays: 7 },
          { kind: 'assessment' as const, name: 'Avaliação técnica', expectedDays: 7 },
          { kind: 'interview' as const, name: 'Entrevista com o gestor', expectedDays: 7 },
          { kind: 'decision' as const, name: 'Decisão', expectedDays: 3 },
          { kind: 'offer' as const, name: 'Proposta', expectedDays: 5 },
        ],
      },
      {
        key: DEMO_TEMPLATES.internal,
        name: 'Interno',
        description: 'Recrutamento interno: candidatura, conversa com o gestor da vaga e decisão.',
        stages: [
          { kind: 'application' as const, name: 'Candidatura interna' },
          { kind: 'interview' as const, name: 'Conversa com o gestor', expectedDays: 7 },
          { kind: 'decision' as const, name: 'Decisão', expectedDays: 3 },
          { kind: 'offer' as const, name: 'Proposta', expectedDays: 3 },
        ],
      },
    ];
    for (const template of templates) {
      const id = story.id(template.key);
      if (existing.has(id)) continue;
      await writePipelineTemplate(ctx, { newId: id, name: template.name, description: template.description, stages: template.stages });
    }
  },
};
