/**
 * Operation group `templates`'s part of the `performance` area's demo, written through the entry
 * point with ids from story keys:
 *
 * - the Rating Scale "Desempenho" with four labels, evenly spaced;
 * - "Avaliação anual 180" (self and manager; questions, competencies, overall), published, the
 *   template of the demo's first cycle;
 * - "Avaliação operacional 90" (manager only; a short questions section, competencies, overall),
 *   published, for the plant;
 * - "Avaliação de início de vínculo" (manager only, five questions and a development note, no
 *   overall section: development-only), left as a draft, so the templates page shows one.
 * - The Review Programme "Avaliação aos seis meses" over the operational template, anchored on
 *   admission plus six months, for the employees of the Manaus plant; the `cycles` part activates
 *   it.
 * - The programme "Avaliação de início de vínculo" made from the Brazil pack's early-tenure preset
 *   (the end of each trial term, manager only), left as a draft: the preset is off by default.
 *
 * Copy a customer would type is in Brazilian Portuguese, with English beside it for the Lisbon
 * entity.
 */
import type { DemoSeed, DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalizedText } from './common';
import type { SectionDefinition, TemplateDefinition } from './domain/definition';
import { saveProgramme } from './programmes';
import { publishRatingScale, publishTemplate, saveTemplateDraft } from './templates';
import { publishMatrix, publishPotentialScale } from './talent';

const text = (ptBr: string, en: string): LocalizedText => ({ 'pt-br': ptBr, en });

/** The story keys of this group's records, read by the `cycles` and `reviews` parts. */
export const DEMO_KEYS = {
  scale: 'performance:rating-scale:desempenho',
  annual: 'performance:template:annual-180',
  leadership: 'performance:template:leadership-360',
  operational: 'performance:template:operational-90',
  earlyTenure: 'performance:template:early-tenure',
  sixMonths: 'performance:programme:six-months',
  earlyTenureProgramme: 'performance:programme:early-tenure',
} as const;

/** The offsets of "Avaliação aos seis meses": open ten weeks before the six months, done by the twentieth day before. */
export const SIX_MONTH_OFFSETS = { opens: -70, answeringDue: -55, answeringCutoff: -45, conclusionDue: -40, releaseFrom: -40, releaseUntil: -20 } as const;

const AGREEMENT_POINTS = [
  text('Raramente', 'Rarely'),
  text('Às vezes', 'Sometimes'),
  text('Com frequência', 'Often'),
  text('Quase sempre', 'Almost always'),
  text('Sempre', 'Always'),
];

const AGREEMENT_ANCHORS = [
  text('Precisa de acompanhamento próximo para entregar.', 'Needs close follow-up to deliver.'),
  text('Entrega parte do combinado, com apoio.', 'Delivers part of what was agreed, with support.'),
  text('Entrega o combinado na maior parte do tempo.', 'Delivers what was agreed most of the time.'),
  text('Entrega o combinado e antecipa problemas.', 'Delivers what was agreed and anticipates problems.'),
  text('Vai além do combinado e ajuda o time a entregar.', 'Goes beyond what was agreed and helps the team deliver.'),
];

const scale = { points: AGREEMENT_POINTS.map((label, index) => ({ label, anchor: AGREEMENT_ANCHORS[index]! })) };

const results: SectionDefinition = {
  id: 'results',
  instrument: 'questions',
  title: text('Resultados do período', 'Results of the period'),
  description: text('Pense no período inteiro, não só nas últimas semanas.', 'Think of the whole period, not only the last few weeks.'),
  weight: 2,
  computable: true,
  answeredBy: { self: 0, manager: 1 },
  scale,
  items: [
    { id: 'delivery', kind: 'rating', text: text('Entrega o que foi combinado, no prazo', 'Delivers what was agreed, on time'), allowNotApplicable: true, commentAtOrBelow: 2 },
    { id: 'quality', kind: 'rating', text: text('Cuida da qualidade do próprio trabalho', 'Takes care of the quality of their own work'), commentAtOrBelow: 2 },
    { id: 'safety', kind: 'rating', text: text('Segue as regras de segurança e cuida dos colegas', 'Follows the safety rules and looks after colleagues'), allowNotApplicable: true },
    { id: 'highlights', kind: 'comment', text: text('O que marcou o período?', 'What stood out in the period?') },
  ],
};

const competencies: SectionDefinition = {
  id: 'competencies',
  instrument: 'competencies',
  title: text('Competências', 'Competencies'),
  description: text('As competências esperadas para a função, com o nível esperado.', 'The competencies expected for the role, with the expected level.'),
  weight: 1,
  answeredBy: { self: 0, manager: 1 },
  allowNotApplicable: true,
  commentAtOrBelow: 1,
};

/** The same competencies section for a template the manager alone answers. */
const managerCompetencies: SectionDefinition = { ...competencies, answeredBy: { manager: 1 } } as SectionDefinition;

const overall: SectionDefinition = { id: 'overall', instrument: 'overall', title: text('Conclusão', 'Conclusion') };

const operationalResults: SectionDefinition = {
  id: 'routine',
  instrument: 'questions',
  title: text('Rotina na operação', 'Routine on the floor'),
  weight: 2,
  computable: true,
  answeredBy: { manager: 1 },
  scale,
  items: [
    { id: 'delivery', kind: 'rating', text: text('Cumpre a produção combinada do turno', 'Meets the agreed output of the shift'), commentAtOrBelow: 2 },
    { id: 'safety', kind: 'rating', text: text('Usa os equipamentos de proteção e segue os procedimentos', 'Uses protective equipment and follows the procedures') },
  ],
};

const earlyTenure: SectionDefinition = {
  id: 'first_months',
  instrument: 'questions',
  title: text('Primeiros meses', 'First months'),
  weight: 1,
  computable: false,
  answeredBy: { manager: 1 },
  scale,
  items: [
    { id: 'routine', kind: 'rating', text: text('Já conhece a rotina da área', 'Already knows the routine of the area') },
    { id: 'tools', kind: 'rating', text: text('Usa as ferramentas e sistemas da função', 'Uses the tools and systems of the role') },
    { id: 'team', kind: 'rating', text: text('Integrou-se ao time', 'Has joined in with the team') },
    { id: 'questions', kind: 'rating', text: text('Pergunta quando tem dúvida', 'Asks when in doubt') },
    { id: 'safety', kind: 'rating', text: text('Conhece as regras de segurança do local', 'Knows the safety rules of the site') },
    { id: 'development', kind: 'comment', text: text('O que vamos desenvolver nos próximos meses?', 'What will we develop in the next months?'), required: true },
  ],
};

async function published(ctx: CommandContext, story: DemoStory, key: string, code: string, name: LocalizedText, definition: TemplateDefinition): Promise<void> {
  const draft = await saveTemplateDraft(ctx, { id: story.id(key), code, name, definition });
  await publishTemplate(ctx, { templateId: draft.id }, { expectedVersion: draft.version });
}

async function seed(ctx: CommandContext, story: DemoStory): Promise<void> {
  const ratingScale = await publishRatingScale(ctx, {
    id: story.id(DEMO_KEYS.scale),
    family: 'desempenho',
    name: text('Desempenho', 'Performance'),
    labels: [
      { code: 'below', name: text('Abaixo do esperado', 'Below expectations'), from: '0' },
      { code: 'meets', name: text('Dentro do esperado', 'Meets expectations'), from: '50' },
      { code: 'above', name: text('Acima do esperado', 'Above expectations'), from: '70' },
      { code: 'outstanding', name: text('Excepcional', 'Outstanding'), from: '85' },
    ],
  });
  const scaleId: Id = ratingScale.id;
  const potentialScale = await publishPotentialScale(ctx, { id: story.id('performance:potential-scale'), name: text('Potencial', 'Potential'), labels: [
    { code: 'deepen', name: text('Aprofundar', 'Deepen') }, { code: 'broaden', name: text('Ampliar', 'Broaden') }, { code: 'expand', name: text('Expandir', 'Expand') },
  ] });
  const columns = [
    { code: 'foundation', name: text('Fundamentos', 'Foundation'), labels: ['below'] },
    { code: 'consistent', name: text('Consistência', 'Consistency'), labels: ['meets'] },
    { code: 'impact', name: text('Impacto', 'Impact'), labels: ['above', 'outstanding'] },
  ];
  const rows = potentialScale.labels.map(label => ({ ...label, labels: [label.code] }));
  const matrix = await publishMatrix(ctx, { id: story.id('performance:talent-matrix'), name: text('Matriz de talentos', 'Talent Matrix'), definition: {
    columns, rows, cells: rows.flatMap(row => columns.map(column => ({ column: column.code, row: row.code,
      name: { 'pt-br': `${column.name['pt-br']} · ${row.name['pt-br']}`, 'en': `${column.name.en} · ${row.name.en}` },
    }))),
  } });
  await published(ctx, story, DEMO_KEYS.annual, 'annual_180', text('Avaliação anual 180', 'Annual review 180'), {
    relations: ['self', 'manager'],
    releaseMode: 'manager_within_window',
    conclusionApproval: false,
    ratingScaleId: scaleId,
    potentialScaleId: potentialScale.id,
    matrixId: matrix.id,
    calibration: 'optional',
    sections: [results, competencies, overall, { id: 'potential', instrument: 'potential', title: text('Potencial', 'Potential'), items: [
      { id: 'agility', text: text('Agilidade de aprendizagem', 'Learning agility') },
      { id: 'scope', text: text('Ampliação do escopo assumido', 'Growth in scope taken on') },
      { id: 'drive', text: text('Iniciativa', 'Drive') },
    ] }],
  });
  await published(ctx, story, DEMO_KEYS.operational, 'operational_90', text('Avaliação operacional 90', 'Operational review 90'), {
    relations: ['manager'],
    releaseMode: 'manager_within_window',
    conclusionApproval: false,
    ratingScaleId: scaleId,
    sections: [operationalResults, managerCompetencies, overall],
  });
  await published(ctx, story, DEMO_KEYS.leadership, 'leadership_360', text('Liderança 360', 'Leadership 360'), {
    relations: ['self', 'manager', 'peer', 'report'], releaseMode: 'manager_within_window', conclusionApproval: false, ratingScaleId: null,
    sections: [{ ...results, answeredBy: { self: 0, manager: 1, peer: 1, report: 1 } } as SectionDefinition],
  });
  await saveTemplateDraft(ctx, {
    id: story.id(DEMO_KEYS.earlyTenure),
    code: 'early_tenure',
    name: text('Avaliação de início de vínculo', 'Early-tenure review'),
    description: text('Conversa do gestor nos primeiros meses; não gera nota.', 'The manager\'s conversation in the first months; it gives no rating.'),
    definition: { relations: ['manager'], releaseMode: 'manager_within_window', conclusionApproval: false, ratingScaleId: null, sections: [earlyTenure] },
  });
  const plant = { kind: 'unit', values: [story.unit('unit:manaus-plant').id], descendants: true };
  await saveProgramme(ctx, {
    id: story.id(DEMO_KEYS.sixMonths),
    name: 'Avaliação aos seis meses',
    templateId: story.id(DEMO_KEYS.operational),
    anchor: { kind: 'admission', parameters: { months: 6 } },
    offsets: SIX_MONTH_OFFSETS,
    rule: { predicates: [plant, { kind: 'relationship_kind', values: ['employee'] }] },
  });
  await saveProgramme(ctx, {
    id: story.id(DEMO_KEYS.earlyTenureProgramme),
    name: 'Avaliação de início de vínculo',
    templateId: story.id(DEMO_KEYS.earlyTenure),
    preset: 'early_tenure',
    rule: { predicates: [plant] },
  });
}

export const demo: Omit<DemoSeed, 'dependsOn'> = { seed };
